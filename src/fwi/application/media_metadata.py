"""Remove identity-bearing metadata from evidence files before storage (BL-2, decision D07-3).

Standard library only. Every check fails closed: a file that does not parse exactly as described here is refused.
- JPEG: keep SOI, APP0, tables, the frame, scans with their entropy-coded data, and EOI; drop APP1-APP15 and COM.
- PNG: keep the critical chunks plus sRGB, gAMA, cHRM, pHYs, tRNS, bKGD and sBIT after validating length, CRC,
  order, duplicates and values; drop every other ancillary chunk (tEXt, iTXt, zTXt, eXIf, tIME, iCCP, unknown).
- PDF: not rewritten, because metadata cannot be removed reliably without a parser. A PDF that carries document
  metadata, or a structure that can hide it, is refused; PDFs of real documents stay blocked until an ADR.
"""
import re
import struct
import zlib


class Rejected(ValueError):
    """The file is malformed or carries content that cannot be removed safely."""


def sanitize(media_type: str, content: bytes) -> bytes:
    """Return the bytes to store. The result never contains a removed segment or chunk."""
    try:
        if media_type == 'image/jpeg':
            return _jpeg(content)
        if media_type == 'image/png':
            return _png(content)
        if media_type == 'application/pdf':
            return _pdf(content)
    except Rejected:
        raise
    except (struct.error, IndexError, KeyError, ValueError):
        raise Rejected('malformed file') from None
    raise Rejected('unsupported media type')


_JPEG_SOF = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
_JPEG_KEEP = _JPEG_SOF | {0xC4, 0xCC, 0xDB, 0xDD, 0xE0}  # DHT, DAC, DQT, DRI and APP0
_JPEG_DROP = set(range(0xE1, 0xF0)) | {0xFE}  # APP1-APP15 (Exif, XMP, ICC, IPTC, ...) and COM
_JPEG_RST = set(range(0xD0, 0xD8))


def _jpeg(data: bytes) -> bytes:
    if data[:2] != b'\xff\xd8':
        raise Rejected('missing JPEG SOI')
    out = bytearray(b'\xff\xd8')
    i, n = 2, len(data)
    frame = scan = False
    while True:
        if i >= n or data[i] != 0xFF:
            raise Rejected('expected a JPEG marker')
        while i < n and data[i] == 0xFF:  # optional fill bytes before a marker
            i += 1
        if i >= n:
            raise Rejected('truncated JPEG marker')
        marker = data[i]
        i += 1
        if marker == 0xD9:  # EOI
            if not (frame and scan):
                raise Rejected('JPEG ends before a frame and a scan')
            if i != n:
                raise Rejected('data after JPEG EOI')
            return bytes(out + b'\xff\xd9')
        if marker not in _JPEG_KEEP and marker not in _JPEG_DROP and marker != 0xDA:
            raise Rejected('unsupported JPEG marker')
        if i + 2 > n:
            raise Rejected('truncated JPEG segment')
        length = struct.unpack('>H', data[i:i + 2])[0]
        if length < 2 or i + length > n:
            raise Rejected('invalid JPEG segment length')
        body = data[i:i + length]
        i += length
        if marker in _JPEG_DROP:
            continue
        if marker == 0xDA:  # SOS: header, then entropy-coded data up to the next real marker
            if not frame:
                raise Rejected('JPEG scan before the frame')
            start = i
            while True:
                j = data.find(b'\xff', i)
                if j < 0 or j + 1 >= n:
                    raise Rejected('truncated JPEG scan')
                if data[j + 1] == 0x00 or data[j + 1] in _JPEG_RST:  # byte stuffing or restart marker
                    i = j + 2
                    continue
                break
            out += b'\xff\xda' + body + data[start:j]
            i = j
            scan = True
            continue
        if marker in _JPEG_SOF:
            if frame:
                raise Rejected('more than one JPEG frame')
            frame = True
        out += bytes((0xFF, marker)) + body


_PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'
_PNG_KEEP = {b'sRGB', b'gAMA', b'cHRM', b'pHYs', b'tRNS', b'bKGD', b'sBIT'}
_PNG_BEFORE_PLTE = {b'sRGB', b'gAMA', b'cHRM', b'sBIT'}
_PNG_AFTER_PLTE = {b'tRNS', b'bKGD'}
_PNG_DEPTHS = {0: {1, 2, 4, 8, 16}, 2: {8, 16}, 3: {1, 2, 4, 8}, 4: {8, 16}, 6: {8, 16}}
_PNG_CHANNELS = {0: 1, 2: 3, 3: 3, 4: 2, 6: 4}
_U31 = 2 ** 31 - 1


def _png(data: bytes) -> bytes:
    if data[:8] != _PNG_SIGNATURE:
        raise Rejected('missing PNG signature')
    out = bytearray(_PNG_SIGNATURE)
    i, n = 8, len(data)
    header = palette = None
    seen = set()
    in_idat = idat_done = False
    while True:
        if i + 12 > n:
            raise Rejected('truncated PNG chunk')
        length = struct.unpack('>I', data[i:i + 4])[0]
        kind = data[i + 4:i + 8]
        if length > _U31 or i + 12 + length > n:
            raise Rejected('invalid PNG chunk length')
        if not all(65 <= c <= 90 or 97 <= c <= 122 for c in kind) or kind[2] & 0x20:
            raise Rejected('invalid PNG chunk type')
        body = data[i + 8:i + 8 + length]
        if zlib.crc32(kind + body) != struct.unpack('>I', data[i + 8 + length:i + 12 + length])[0]:
            raise Rejected('PNG chunk CRC mismatch')
        chunk = data[i:i + 12 + length]
        i += 12 + length
        if header is None:
            if kind != b'IHDR':
                raise Rejected('PNG must start with IHDR')
            header = _png_header(body)
            out += chunk
            continue
        if kind == b'IDAT':
            if idat_done:
                raise Rejected('PNG IDAT chunks must be consecutive')
            if header[1] == 3 and palette is None:
                raise Rejected('PNG palette image without PLTE before IDAT')
            in_idat = True
            out += chunk
            continue
        if in_idat:
            in_idat, idat_done = False, True
        if kind == b'IEND':
            if length or not idat_done:
                raise Rejected('invalid PNG IEND')
            if i != n:
                raise Rejected('data after PNG IEND')
            return bytes(out + chunk)
        if kind == b'PLTE':
            entries = length // 3
            if (palette is not None or idat_done or seen & _PNG_AFTER_PLTE or header[1] in (0, 4) or not length or length % 3
                    or entries > 256 or (header[1] == 3 and entries > 2 ** header[0])):
                raise Rejected('invalid or misplaced PNG PLTE')
            palette = entries
            out += chunk
            continue
        if not kind[0] & 0x20:
            raise Rejected('unknown or duplicate critical PNG chunk')
        if kind not in _PNG_KEEP:
            continue  # removed: tEXt, iTXt, zTXt, eXIf, tIME, iCCP and unknown ancillary chunks
        if kind in seen or idat_done:
            raise Rejected('duplicate or late PNG ancillary chunk')
        if kind in _PNG_BEFORE_PLTE and palette is not None:
            raise Rejected('PNG chunk must precede PLTE')
        if kind in _PNG_AFTER_PLTE and header[1] == 3 and palette is None:
            raise Rejected('PNG chunk must follow PLTE')
        if not _png_ancillary_valid(kind, body, header, palette):
            raise Rejected('invalid PNG ancillary chunk')
        seen.add(kind)
        out += chunk


def _png_header(body: bytes) -> tuple:
    if len(body) != 13:
        raise Rejected('invalid PNG IHDR')
    width, height, depth, color, compression, filtering, interlace = struct.unpack('>IIBBBBB', body)
    if (not 0 < width <= _U31 or not 0 < height <= _U31 or depth not in _PNG_DEPTHS.get(color, ())
            or compression or filtering or interlace not in (0, 1)):
        raise Rejected('invalid PNG IHDR')
    return depth, color


def _png_ancillary_valid(kind: bytes, body: bytes, header: tuple, palette) -> bool:
    depth, color = header
    size = len(body)
    if kind == b'sRGB':
        return size == 1 and body[0] <= 3
    if kind == b'gAMA':
        return size == 4 and 0 < struct.unpack('>I', body)[0] <= _U31
    if kind == b'cHRM':
        return size == 32 and all(v <= _U31 for v in struct.unpack('>8I', body))
    if kind == b'pHYs':
        return size == 9 and body[8] in (0, 1) and all(v <= _U31 for v in struct.unpack('>II', body[:8]))
    if kind == b'sBIT':
        sample = 8 if color == 3 else depth
        return size == _PNG_CHANNELS[color] and all(0 < v <= sample for v in body)
    if kind == b'bKGD':
        if color == 3:
            return size == 1 and body[0] < palette
        count = 1 if color in (0, 4) else 3
        return size == 2 * count and all(v < 2 ** depth for v in struct.unpack('>%dH' % count, body))
    if kind == b'tRNS':
        if color == 3:
            return 0 < size <= palette
        if color in (0, 2):
            count = 1 if color == 0 else 3
            return size == 2 * count and all(v < 2 ** depth for v in struct.unpack('>%dH' % count, body))
        return False  # colour types 4 and 6 already carry alpha
    return False


# Document information, XMP, compressed object streams, encryption, embedded files and hex-escaped names.
_PDF_REFUSED = re.compile(
    rb'/(?:Info|Author|Creator|Producer|Title|Subject|Keywords|CreationDate|ModDate|Metadata'
    rb'|PieceInfo|ObjStm|XRefStm|Encrypt|EmbeddedFile)(?![A-Za-z0-9])'
    rb'|x:xmpmeta|<\?xpacket|/[^\s()<>\[\]{}/%]*#[0-9A-Fa-f]{2}')


def _pdf(data: bytes) -> bytes:
    if _PDF_REFUSED.search(data):
        raise Rejected('PDF carries document metadata or a structure that can hide it')
    return data
