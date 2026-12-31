"""BL-2 evidence metadata removal. Synthetic fixtures only: every image and PDF here is built in code or is the
existing tiny synthetic fixture; the metadata values are invented test strings, not real locations or devices."""
import hashlib
import struct
import zlib
import pytest
from sqlalchemy import select
from auth_support import TestClient,login_client
from test_demo_postgresql import database,counts
from test_p0_completion_postgresql import evidence,event
from test_evidence_closure_postgresql import FORMATS,pdf_bytes
from private_evidence_fixture import secure_test_root
from fwi.api.app import create_app
from fwi.application.media_metadata import Rejected,sanitize
from fwi.infrastructure.database.models import EvidenceFile

JPEG=FORMATS['synthetic.jpg']
PNG=FORMATS['synthetic.png']
SIG=b'\x89PNG\r\n\x1a\n'


def segment(marker,payload):
 return bytes((0xFF,marker))+struct.pack('>H',len(payload)+2)+payload


def jpeg_segments(data):
 """Offsets of the marker segments before the first scan of a JPEG fixture."""
 found,i=[],2
 while data[i+1]!=0xDA:
  length=struct.unpack('>H',data[i+2:i+4])[0];found.append((data[i+1],i,i+2+length));i+=2+length
 return found


def tagged_jpeg(data=JPEG):
 exif=b'Exif\x00\x00MM\x00*\x00\x00\x00\x08SYNTHETIC-GPS-0.0,0.0 SYNTHETIC-DEVICE 2026:12:31'
 head=segment(0xE1,exif)+segment(0xE2,b'ICC_PROFILE\x00synthetic')+segment(0xED,b'Photoshop 3.0\x00synthetic-iptc')+segment(0xFE,b'synthetic comment')
 return data[:2]+head+data[2:-2]+segment(0xE1,b'http://ns.adobe.com/xap/1.0/\x00synthetic-xmp')+data[-2:]


def chunk(kind,body):
 return struct.pack('>I',len(body))+kind+body+struct.pack('>I',zlib.crc32(kind+body))


def png(color=2,depth=8,before=(),plte=None,after=(),tail=()):
 channels={0:1,2:3,3:1,4:2,6:4}[color]
 header=chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,depth,color,0,0,0))
 body=SIG+header+b''.join(before)+(chunk(b'PLTE',plte) if plte is not None else b'')+b''.join(after)
 return body+chunk(b'IDAT',zlib.compress(b'\x00'+b'\x00'*max(1,channels*depth//8)))+b''.join(tail)+chunk(b'IEND',b'')


METADATA_CHUNKS=(chunk(b'tEXt',b'Author\x00synthetic'),chunk(b'iTXt',b'Comment\x00\x00\x00\x00\x00synthetic'),chunk(b'zTXt',b'Title\x00\x00'+zlib.compress(b'synthetic')),
 chunk(b'eXIf',b'MM\x00*\x00\x00\x00\x08SYNTHETIC-GPS'),chunk(b'tIME',b'\x07\xea\x0c\x1f\x00\x00\x00'),chunk(b'iCCP',b'synthetic\x00\x00'+zlib.compress(b'icc')),chunk(b'prVt',b'synthetic private'))


def test_existing_synthetic_fixtures_are_stored_unchanged():
 assert sanitize('image/jpeg',JPEG)==JPEG and sanitize('image/png',PNG)==PNG
 assert sanitize('application/pdf',pdf_bytes())==pdf_bytes()


def test_jpeg_drops_app1_to_app15_and_com_and_keeps_app0_tables_and_scan():
 tagged=tagged_jpeg();clean=sanitize('image/jpeg',tagged)
 assert clean==JPEG and len(tagged)>len(JPEG)
 for marker in [b'Exif',b'ICC_PROFILE',b'Photoshop',b'synthetic comment',b'ns.adobe.com',b'SYNTHETIC-GPS']:assert marker not in clean
 assert [m for m,_,_ in jpeg_segments(clean)]==[m for m,_,_ in jpeg_segments(JPEG)] and jpeg_segments(clean)[0][0]==0xE0


def test_jpeg_markers_between_scan_and_eoi_are_handled():
 restart=JPEG[:-2]+b'\xff\xd0\x00\xff\x00'+segment(0xFE,b'late synthetic comment')+JPEG[-2:]
 assert sanitize('image/jpeg',restart)==JPEG[:-2]+b'\xff\xd0\x00\xff\x00'+JPEG[-2:]


def jpeg_cases():
 sof=next((s,e) for m,s,e in jpeg_segments(JPEG) if m==0xC0)
 return {'data after EOI':JPEG+b'\x00','missing EOI':JPEG[:-2],'segment length beyond end':JPEG[:4]+b'\xff\xff'+JPEG[6:],
  'segment length below two':JPEG[:2]+b'\xff\xfe\x00\x01'+JPEG[2:],'EOI before any scan':JPEG[:2]+b'\xff\xd9',
  'scan before frame':JPEG[:2]+b'\xff\xda\x00\x08\x01\x01\x00\x00\x3f\x00\x00\xff\xd9','second frame':JPEG[:sof[1]]+JPEG[sof[0]:sof[1]]+JPEG[sof[1]:],
  'reserved marker':JPEG[:2]+b'\xff\xc8\x00\x02'+JPEG[2:],'restart outside a scan':JPEG[:2]+b'\xff\xd0'+JPEG[2:],
  'no marker where expected':JPEG[:2]+b'\x00'+JPEG[2:],'missing SOI':JPEG[2:]}


@pytest.mark.parametrize('case',list(jpeg_cases()))
def test_jpeg_fails_closed(case):
 with pytest.raises(Rejected):sanitize('image/jpeg',jpeg_cases()[case])


def test_png_drops_metadata_and_unknown_ancillary_chunks():
 tagged=PNG[:33]+b''.join(METADATA_CHUNKS)+PNG[33:-12]+chunk(b'tEXt',b'Late\x00synthetic')+PNG[-12:]
 clean=sanitize('image/png',tagged)
 assert clean==PNG
 for kind in [b'tEXt',b'iTXt',b'zTXt',b'eXIf',b'tIME',b'iCCP',b'prVt',b'synthetic']:assert kind not in clean


def test_png_keeps_validated_rendering_chunks_byte_for_byte():
 kept=(chunk(b'cHRM',struct.pack('>8I',31270,32900,64000,33000,30000,60000,15000,6000)),chunk(b'gAMA',struct.pack('>I',45455)),chunk(b'sBIT',b'\x08\x08\x08'),chunk(b'sRGB',b'\x00'))
 rgb=png(before=kept,after=(chunk(b'bKGD',struct.pack('>3H',255,255,255)),chunk(b'tRNS',struct.pack('>3H',0,0,0)),chunk(b'pHYs',struct.pack('>IIB',3780,3780,1))))
 assert sanitize('image/png',rgb)==rgb
 palette=png(color=3,before=(chunk(b'gAMA',struct.pack('>I',45455)),),plte=b'\x00\x00\x00\xff\xff\xff',after=(chunk(b'tRNS',b'\x00'),chunk(b'bKGD',b'\x01')))
 assert sanitize('image/png',palette)==palette


def png_cases():
 gama=chunk(b'gAMA',struct.pack('>I',45455));plte=b'\x00\x00\x00'
 return {'CRC mismatch':PNG[:-1]+bytes([PNG[-1]^1]),'truncated chunk':PNG[:-5],'data after IEND':PNG+b'\x00',
  'IHDR not first':SIG+gama+PNG[8:],'unknown critical chunk':PNG[:33]+chunk(b'ABCD',b'')+PNG[33:],'reserved bit set':PNG[:33]+chunk(b'abcd',b'')+PNG[33:],
  'chunk length beyond end':PNG[:33]+struct.pack('>I',2**30)+b'tEXt'+PNG[33:],'second IHDR':PNG[:33]+PNG[8:33]+PNG[33:],
  'duplicate sRGB':png(before=(chunk(b'sRGB',b'\x00'),chunk(b'sRGB',b'\x00'))),'sRGB after PLTE':png(color=3,plte=plte,after=(chunk(b'sRGB',b'\x00'),)),
  'tRNS before PLTE':png(color=3,before=(chunk(b'tRNS',b'\x00'),),plte=plte),'tRNS on RGBA':png(color=6,before=(chunk(b'tRNS',b'\x00\x01'),)),
  'tRNS longer than palette':png(color=3,plte=plte,after=(chunk(b'tRNS',b'\x00\x00'),)),'gAMA zero':png(before=(chunk(b'gAMA',b'\x00\x00\x00\x00'),)),
  'sRGB intent out of range':png(before=(chunk(b'sRGB',b'\x04'),)),'pHYs unit out of range':png(before=(chunk(b'pHYs',struct.pack('>IIB',1,1,2)),)),
  'sBIT wrong length':png(before=(chunk(b'sBIT',b'\x08'),)),'sBIT above depth':png(before=(chunk(b'sBIT',b'\x09\x08\x08'),)),
  'bKGD out of range':png(after=(chunk(b'bKGD',struct.pack('>3H',256,0,0)),)),'bKGD index beyond palette':png(color=3,plte=plte,after=(chunk(b'bKGD',b'\x01'),)),
  'cHRM wrong length':png(before=(chunk(b'cHRM',b'\x00'*31),)),'PLTE in greyscale':png(color=0,plte=plte),'palette image without PLTE':png(color=3),
  'PLTE length not a multiple of 3':png(color=3,plte=b'\x00\x00'),'kept chunk after IDAT':png(tail=(gama,)),
  'split IDAT':png(tail=(chunk(b'tEXt',b'x\x00y'),chunk(b'IDAT',zlib.compress(b'\x00\x00\x00\x00')))),'IEND with data':PNG[:-12]+chunk(b'IEND',b'x'),
  'invalid bit depth':png(depth=3),'missing signature':PNG[8:]}


@pytest.mark.parametrize('case',list(png_cases()))
def test_png_fails_closed(case):
 with pytest.raises(Rejected):sanitize('image/png',png_cases()[case])


def with_trailer_entry(entry):
 data=pdf_bytes();return data.replace(b'/Size 5 /Root 1 0 R',b'/Size 5 /Root 1 0 R '+entry)


@pytest.mark.parametrize('entry',[b'/Info 9 0 R',b'/Author (synthetic)',b'/Creator (synthetic)',b'/Producer (synthetic)',b'/Title (synthetic)',b'/Subject (x)',b'/Keywords (x)',
 b'/CreationDate (D:20261231)',b'/ModDate (D:20261231)',b'/Metadata 9 0 R',b'/PieceInfo 9 0 R',b'/ObjStm 9 0 R',b'/XRefStm 99',b'/Encrypt 9 0 R',b'/EmbeddedFile 9 0 R',
 b'/Auth#6Fr (synthetic)',b'(<x:xmpmeta>)',b'(<?xpacket begin?>)'])
def test_pdf_with_document_metadata_or_hiding_structure_is_refused(entry):
 with pytest.raises(Rejected):sanitize('application/pdf',with_trailer_entry(entry))


def test_plain_synthetic_pdf_is_kept_and_similar_names_are_not_refused():
 assert sanitize('application/pdf',with_trailer_entry(b'/Titles []'))==with_trailer_entry(b'/Titles []')
 with pytest.raises(Rejected):sanitize('text/html',b'<html>')


@pytest.mark.parametrize('media,tagged,clean',[('image/jpeg',tagged_jpeg(),JPEG),('image/png',PNG[:33]+b''.join(METADATA_CHUNKS)+PNG[33:],PNG)])
def test_upload_stores_hashes_and_serves_only_the_stripped_bytes(database,tmp_path,monkeypatch,media,tagged,clean):
 secure_test_root(tmp_path);monkeypatch.setenv('FWI_EVIDENCE_ROOT',str(tmp_path));app=create_app()
 try:
  with TestClient(app) as c:
   identifier=evidence(c,event(c));url='/demo/v0.1/evidence/'+identifier+'/content'
   r=c.post(url,content=tagged,headers={'Content-Type':media});assert r.status_code==201,r.text
   body=r.json();assert body['sha256']==hashlib.sha256(clean).hexdigest()!=hashlib.sha256(tagged).hexdigest() and body['size_bytes']==len(clean)
   stored=list(tmp_path.iterdir());assert len(stored)==1 and stored[0].read_bytes()==clean
   with database() as s:
    row=s.scalar(select(EvidenceFile));assert row.sha256==body['sha256'] and row.size_bytes==len(clean)
   login_client(c,'site_a_reader');read=c.get(url);assert read.status_code==200 and read.content==clean
 finally:app.state.session_factory.kw['bind'].dispose()


@pytest.mark.parametrize('media,content',[('application/pdf',with_trailer_entry(b'/Producer (synthetic)')),('image/png',PNG[:-1]+bytes([PNG[-1]^1])),('image/jpeg',JPEG+b'\x00')])
def test_refused_upload_leaves_no_file_row_or_audit(database,tmp_path,monkeypatch,media,content):
 secure_test_root(tmp_path);monkeypatch.setenv('FWI_EVIDENCE_ROOT',str(tmp_path));app=create_app()
 try:
  with TestClient(app) as c:
   identifier=evidence(c,event(c));before=counts(database)
   r=c.post('/demo/v0.1/evidence/'+identifier+'/content',content=content,headers={'Content-Type':media})
   assert r.status_code==400,r.text
   assert list(tmp_path.iterdir())==[] and counts(database)==before
 finally:app.state.session_factory.kw['bind'].dispose()
