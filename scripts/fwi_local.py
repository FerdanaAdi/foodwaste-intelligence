"""LOCAL_OPERATOR command line used by deploy/fwi-local.ps1 (ADR-005).

  check    prerequisites PowerShell cannot see: Python version, packages, code from this repository, PostgreSQL 18
  prepare  create the persistent schema if missing, migrate it to head, initialize the local operator (idempotent)
  serve    run the backend in LOCAL_OPERATOR mode on 127.0.0.1 over HTTPS (blocks until stopped)
  probe    readiness of the whole chain: backend /ready, the frontend page and /auth/mode through the frontend proxy

Environment: FWI_LOCAL_DATABASE_URL (no password; pgpass authenticates), FWI_LOCAL_SCHEMA, FWI_EVIDENCE_ROOT and, for
serve, FWI_TLS_CERTFILE and FWI_TLS_KEYFILE; probe needs FWI_BACKEND_CA_FILE. Nothing here drops, overwrites or
deletes data. Errors name the failing check, never a connection string or credential.
"""
import argparse
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = re.compile(r'^fwi_local_[a-z0-9_]{1,40}$')


def fail(message):
    print(json.dumps({'ok': False, 'error': message}))
    sys.exit(2)


def settings():
    from sqlalchemy.engine import make_url
    base = os.environ.get('FWI_LOCAL_DATABASE_URL', '')
    schema = os.environ.get('FWI_LOCAL_SCHEMA', 'fwi_local_operator')
    if not SCHEMA.match(schema):
        fail('FWI_LOCAL_SCHEMA must match ^fwi_local_[a-z0-9_]{1,40}$')
    url = make_url(base) if base.startswith('postgresql') else None
    if url is None or url.password or url.host not in ('127.0.0.1', '::1', 'localhost') or url.query:
        fail('FWI_LOCAL_DATABASE_URL must be a loopback PostgreSQL URL without password or query (pgpass authenticates)')
    scoped = url.update_query_dict({'options': f'-csearch_path={schema}'}).render_as_string(hide_password=False)
    return base, schema, scoped


def check(args):
    if sys.version_info < (3, 11):
        fail(f'Python 3.11 or newer is required, found {sys.version.split()[0]}')
    missing = [name for name in ('fastapi', 'uvicorn', 'sqlalchemy', 'alembic', 'psycopg', 'argon2')
               if importlib.util.find_spec(name) is None]
    if missing:
        fail('missing Python packages: ' + ', '.join(missing) + '; install the project with pip install -e .')
    import fwi
    source = Path(fwi.__file__).resolve()
    if (ROOT / 'src').resolve() not in source.parents:
        fail(f'fwi is imported from outside this repository; set PYTHONPATH to {ROOT / "src"}')
    from sqlalchemy import text
    from fwi.infrastructure.database.session import create_engine_for_url
    base, schema, _ = settings()
    engine = create_engine_for_url(base)
    try:
        with engine.connect() as connection:
            version = int(connection.scalar(text("SELECT current_setting('server_version_num')")))
            exists = bool(connection.scalar(text('SELECT count(*) FROM pg_namespace WHERE nspname = :s'),
                                            {'s': schema}))
            can_create = bool(connection.scalar(text("SELECT has_database_privilege(current_database(), 'CREATE')")))
    except Exception as error:  # the class only: driver messages can carry connection detail
        fail(f'PostgreSQL is not reachable ({type(error).__name__}); start the PostgreSQL 18 service and check pgpass')
    finally:
        engine.dispose()
    if not 180000 <= version < 190000:
        fail(f'PostgreSQL 18 is required (ADR-002), found server_version_num {version}')
    if not exists and not can_create:
        fail(f'the database role cannot create schema {schema}')
    print(json.dumps({'ok': True, 'python': sys.version.split()[0], 'postgresql': version, 'schema': schema,
                      'schema_exists': exists}))


def probe(args):
    import http.client
    import ssl
    ca = os.environ.get('FWI_BACKEND_CA_FILE')
    if not (ca and Path(ca).is_file()):
        fail('FWI_BACKEND_CA_FILE must name the CA file of this run')
    context = ssl.create_default_context(cafile=ca)  # verification stays on; only this run's CA is trusted
    result = {}
    for name, port, path, accept in (('backend_ready', args.backend_port, '/ready', 'application/json'),
                                     ('frontend_page', args.frontend_port, '/ringkasan', 'text/html'),
                                     ('proxied_mode', args.frontend_port, '/auth/mode', 'application/json')):
        connection = http.client.HTTPSConnection('127.0.0.1', port, context=context, timeout=5)
        try:
            # Browser-like read: API GETs need the pinned Origin (security.transport); the page does not.
            headers = {'Accept': accept, **({'Origin': 'https://127.0.0.1:5173'} if path.startswith('/auth/') else {})}
            connection.request('GET', path, headers=headers)
            response = connection.getresponse()
            body = response.read(65536)
            result[name] = response.status
            if name == 'proxied_mode' and response.status == 200:
                result['mode'] = json.loads(body).get('mode')
            if name == 'frontend_page' and response.status == 200:
                result['page_is_html'] = b'<div id="root"' in body
        except (OSError, ssl.SSLError, ValueError, http.client.HTTPException) as error:
            result[name] = type(error).__name__
        finally:
            connection.close()
    ok = (result.get('backend_ready') == 200 and result.get('frontend_page') == 200 and result.get('page_is_html')
          and result.get('mode') == 'local_operator')
    print(json.dumps({'ok': bool(ok), **result}))
    sys.exit(0 if ok else 1)


def prepare(args):
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import text
    from fwi.application import local_operator
    from fwi.infrastructure.database.session import create_engine_for_url, create_session_factory
    base, schema, scoped = settings()
    engine = create_engine_for_url(base)
    try:
        with engine.begin() as connection:
            owner = connection.scalar(text(
                'SELECT r.rolname FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner WHERE n.nspname = :s'),
                {'s': schema})
            if owner is None:
                connection.execute(text(f'CREATE SCHEMA "{schema}"'))
                created_schema = True
            elif owner != connection.scalar(text('SELECT current_user')):
                fail(f'schema {schema} exists but is owned by another role; refusing to use it')
            else:
                created_schema = False
    finally:
        engine.dispose()
    factory = create_session_factory(scoped)
    try:
        with factory.kw['bind'].begin() as connection:
            config = Config(str(ROOT / 'alembic.ini'))
            config.attributes['connection'] = connection
            command.upgrade(config, 'head')
            revision = connection.scalar(text('SELECT version_num FROM alembic_version'))
        result = local_operator.initialize(factory, args.organization, args.site)
        with factory() as session:
            counts = {table: session.scalar(text(f'SELECT count(*) FROM "{schema}".{table}'))
                      for table in ('waste_events', 'measurements', 'p1_service_plans', 'p1_procurement_orders')}
    finally:
        factory.kw['bind'].dispose()
    print(json.dumps({'ok': True, 'schema': schema, 'schema_created': created_schema, 'revision': revision,
                      **result, 'record_counts': counts}))


def serve(args):
    import uvicorn
    from fwi.api.app import create_app
    from fwi.infrastructure.ingress import local_server_config
    _, schema, scoped = settings()
    cert, key = os.environ.get('FWI_TLS_CERTFILE'), os.environ.get('FWI_TLS_KEYFILE')
    if not (cert and key and Path(cert).is_file() and Path(key).is_file()):
        fail('FWI_TLS_CERTFILE and FWI_TLS_KEYFILE must name existing files')
    if not os.environ.get('FWI_EVIDENCE_ROOT'):
        fail('FWI_EVIDENCE_ROOT is required (private directory outside the repository)')
    os.environ['FWI_RUNTIME_MODE'] = 'local_operator'
    os.environ['FWI_DATABASE_URL'] = scoped
    app = create_app()
    # local_server_config fixes host 127.0.0.1, disables proxy headers and rejects non-loopback peers (ingress).
    config = local_server_config(app, port=args.port, ssl_certfile=cert, ssl_keyfile=key)
    print(json.dumps({'ok': True, 'serving': f'https://127.0.0.1:{args.port}', 'schema': schema,
                      'mode': app.state.runtime_mode}), flush=True)
    uvicorn.Server(config).run()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', required=True)
    sub.add_parser('check')
    p = sub.add_parser('prepare')
    p.add_argument('--organization', default='Organisasi lokal')
    p.add_argument('--site', default='Dapur lokal')
    s = sub.add_parser('serve')
    s.add_argument('--port', type=int, default=8000)
    r = sub.add_parser('probe')
    r.add_argument('--backend-port', type=int, default=8000)
    r.add_argument('--frontend-port', type=int, default=5173)
    args = parser.parse_args()
    {'check': check, 'prepare': prepare, 'serve': serve, 'probe': probe}[args.command](args)


if __name__ == '__main__':
    main()
