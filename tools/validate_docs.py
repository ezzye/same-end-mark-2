#!/usr/bin/env python3
"""Offline baseline checks; does not establish production security or runtime behavior."""
import base64
import copy
import csv
import hashlib
import ipaddress
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

import rfc8785
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
errors = []
counts = {}

def check(condition, message):
    if not condition:
        errors.append(message)

def strict_json(text):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('duplicate JSON key')
            result[key] = value
        return result
    def invalid_constant(_value):
        raise ValueError('non-finite JSON number')
    return json.loads(text, object_pairs_hook=unique, parse_constant=invalid_constant)

def read(path):
    return strict_json(path.read_text(encoding='utf-8'))

def b64url(value):
    return base64.urlsafe_b64decode(value + '=' * (-len(value) % 4))

def canonical(value):
    return rfc8785.dumps(value)

def verify(public_key, signature, payload):
    try:
        Ed25519PublicKey.from_public_bytes(public_key).verify(signature, payload)
        return True
    except (InvalidSignature, ValueError):
        return False

def external_refs(value):
    if isinstance(value, dict):
        return any((k in ('$ref', '$dynamicRef') and isinstance(v, str) and not v.startswith('#')) or external_refs(v) for k, v in value.items())
    if isinstance(value, list):
        return any(external_refs(item) for item in value)
    return False

def rendition_semantics(config):
    issues = []
    expected = {'audio': (False, True), 'video': (True, False), 'muxed': (True, True)}
    actual = (config['video'] is not None, config['audio'] is not None)
    if expected.get(config['track']) != actual:
        issues.append('track and audio/video configuration mismatch')
    if len(canonical(config)) > 16 * 1024:
        issues.append('configuration exceeds 16 KiB')
    return issues

def semantics(head):
    issues = []
    if len(canonical(head)) > 256 * 1024:
        issues.append('head exceeds 256 KiB')
    if not 0 < head['expiresAtMs'] - head['issuedAtMs'] <= 15000:
        issues.append('head lifetime')
    if head['earliestAvailableMs'] > head['liveEdgeMs']:
        issues.append('window order')
    if (head['sequence'] == 0) != (head['previousHeadHash'] is None):
        issues.append('genesis previous hash')
    # Null binding requires a separately qualified self-contained codec profile;
    # its resolution is intentionally outside this offline fixture-only check.
    init = {(o['sha256'], o['renditionId'], o['track'], o['codecConfigId']) for o in head['objects'] if o['kind'] == 'init'}
    seen = set()
    for obj in head['objects']:
        if obj['kind'] != 'media':
            continue
        identity = (obj['renditionId'], obj['track'], obj['sequence'])
        if identity in seen:
            issues.append('duplicate media identity')
        seen.add(identity)
        if not (head['earliestAvailableMs'] <= obj['mediaStartMs'] and obj['mediaStartMs'] + obj['durationMs'] <= head['liveEdgeMs']):
            issues.append('media object outside head window')
        if obj['initObjectSha256'] is not None and (obj['initObjectSha256'], obj['renditionId'], obj['track'], obj['codecConfigId']) not in init:
            issues.append('init object binding')
    return issues

def main():
    schema_dir, example_dir = ROOT / 'specs/schemas', ROOT / 'specs/examples'
    schemas = sorted(schema_dir.glob('*.schema.json'))
    examples = sorted(example_dir.glob('*.json'))
    check(bool(schemas) and {p.name.removesuffix('.schema.json') for p in schemas} == {p.stem for p in examples}, 'Schema/example names do not match')
    validators = {}
    for path in schemas:
        try:
            schema = read(path)
            Draft202012Validator.check_schema(schema)
            if external_refs(schema):
                errors.append(f'{path.relative_to(ROOT)}: external schema references are forbidden in offline validation')
                continue
            name = path.name.removesuffix('.schema.json')
            validators[name] = Draft202012Validator(schema)
            example = example_dir / (name + '.json')
            if not example.exists():
                errors.append(f'{path.relative_to(ROOT)}: missing matching example')
                continue
            for err in validators[name].iter_errors(read(example)):
                errors.append(f'{example.relative_to(ROOT)}: {err.message}')
        except Exception as exc:
            errors.append(f'{path.relative_to(ROOT)}: schema/example error: {exc}')
    counts['schemas/examples'] = f'{len(schemas)}/{len(examples)}'
    rendition = read(example_dir / 'rendition-config.json')
    check(not rendition_semantics(rendition), 'rendition example semantic errors')
    bad_rendition = copy.deepcopy(rendition)
    bad_rendition['audio'] = None
    check(bool(rendition_semantics(bad_rendition)), 'inconsistent rendition track accepted')
    head = read(example_dir / 'live-head.json')
    validator = validators.get('live-head')
    check(not semantics(head), f'live head semantic errors: {semantics(head)}')
    negatives = ['inconsistent rendition track']
    for name, raw in [('duplicate JSON key', '{"a":1,"a":2}'), ('non-finite JSON number', '{"a":NaN}')]:
        try:
            strict_json(raw)
            errors.append(f'negative fixture accepted: {name}')
        except ValueError:
            pass
        negatives.append(name)
    def negative(name, mutate, expect='schema'):
        candidate = copy.deepcopy(head)
        mutate(candidate)
        try:
            rejected = bool(list(validator.iter_errors(candidate))) if expect == 'schema' else bool(semantics(candidate))
            check(rejected, f'negative fixture accepted: {name}')
        except Exception as exc:
            errors.append(f'negative fixture {name} failed to run: {exc}')
        negatives.append(name)
    negative('oversized descriptor set', lambda x: x.update(objects=x['objects'] * 513))
    negative('unknown major', lambda x: x.update(version='semk2/2'))
    negative('extra media URL', lambda x: x['objects'][0].update(mediaUrl='https://example.invalid/media'))
    negative('oversized object', lambda x: x['objects'][0].update(lengthBytes=16777217))
    negative('zero media duration', lambda x: x['objects'][0].update(durationMs=0))
    negative('malformed hash', lambda x: x['objects'][0].update(sha256='not-a-sha256'))
    negative('unsafe integer', lambda x: x.update(sequence=9007199254740992))
    negative('excess lifetime', lambda x: x.update(expiresAtMs=x['issuedAtMs']+15001), 'semantic')
    negative('invalid window', lambda x: x.update(earliestAvailableMs=x['liveEdgeMs']+1), 'semantic')
    negative('object outside window', lambda x: x['objects'][0].update(mediaStartMs=x['liveEdgeMs']), 'semantic')
    negative('non-genesis without predecessor', lambda x: x.update(sequence=1), 'semantic')
    negative('genesis with predecessor', lambda x: x.update(previousHeadHash='a'*64), 'semantic')
    negative('duplicate media identity', lambda x: x['objects'].append(copy.deepcopy(x['objects'][0])), 'semantic')
    negative('unbound init object', lambda x: x['objects'][0].update(initObjectSha256='a'*64), 'semantic')
    oversized = copy.deepcopy(head)
    oversized['oversizeTestPadding'] = 'x' * (256 * 1024)
    check('head exceeds 256 KiB' in semantics(oversized), 'oversized head byte bound accepted')
    negatives.append('oversized canonical head')
    valid_binding = copy.deepcopy(head)
    init = copy.deepcopy(valid_binding['objects'][0])
    init.update(kind='init', durationMs=0, initObjectSha256=None, sha256='a' * 64)
    valid_binding['objects'][0]['initObjectSha256'] = init['sha256']
    valid_binding['objects'].insert(0, init)
    check(not list(validator.iter_errors(valid_binding)) and not semantics(valid_binding), 'valid init binding rejected')
    counts['negative fixtures'] = len(negatives)

    vector = read(ROOT / 'specs/vectors/live-head-ed25519.json')
    unsigned = {key: value for key, value in head.items() if key != 'signature'}
    payload = canonical(unsigned)
    key, signature = bytes.fromhex(vector['publicKeyHex']), b64url(head['signature'])
    check(base64.urlsafe_b64encode(signature).decode().rstrip('=') == head['signature'], 'non-canonical base64url signature')
    check(payload.decode('utf-8') == vector['canonicalUnsignedUtf8'], 'vector canonical bytes mismatch')
    check(hashlib.sha256(payload).hexdigest() == vector['canonicalUnsignedSha256'], 'vector unsigned hash mismatch')
    check(hashlib.sha256(canonical(head)).hexdigest() == vector['fullHeadSha256'], 'vector full hash mismatch')
    check(head['signature'] == vector['signatureBase64url'], 'vector signature mismatch')
    check(verify(key, signature, payload), 'Ed25519 vector verification failed')
    modified = copy.deepcopy(unsigned); modified['sequence'] += 1
    check(not verify(key, signature, canonical(modified)), 'tampered message signature accepted')
    check(not verify(key, bytes([signature[0] ^ 1]) + signature[1:], payload), 'tampered signature accepted')
    check(not verify(bytes([key[0] ^ 1]) + key[1:], signature, payload), 'wrong public key accepted')
    counts['signature checks'] = 4

    docs = sorted([*ROOT.glob('*.md'), *ROOT.glob('docs/**/*.md'), *ROOT.glob('specs/**/*.md')])
    for path in docs:
        text = path.read_text(encoding='utf-8')
        # Ignore fenced code and external links; historic .local artifacts are intentionally unpublished.
        text = re.sub(r'```.*?```', '', text, flags=re.S)
        for match in re.finditer(r'(?<!!)\[[^\]]+\]\(([^)]+)\)', text):
            link = match.group(1).strip().split(' ', 1)[0].strip('<>')
            parsed = urlsplit(link)
            if parsed.scheme or parsed.netloc or not parsed.path or '.local/' in parsed.path:
                continue
            target = (path.parent / unquote(parsed.path)).resolve()
            if not target.exists():
                errors.append(f'{path.relative_to(ROOT)}: broken relative link {link}')
    counts['markdown files'] = len(docs)

    req_text = (ROOT / 'docs/requirements.md').read_text()
    test_text = (ROOT / 'docs/verification-plan.md').read_text()
    req_list = re.findall(r'^- \*\*(R\d{3})\*\*', req_text, re.M)
    test_list = re.findall(r'^\| (T\d{3}) \|', test_text, re.M)
    ev = read(ROOT / 'docs/evidence/experiments.json')['evidence']
    ev_list = [e['evidenceId'] for e in ev]
    for label, values in [('requirement', req_list), ('test', test_list), ('evidence', ev_list)]:
        check(bool(values) and len(values) == len(set(values)), f'empty or duplicate {label} IDs')
    sets = {'R': set(req_list), 'T': set(test_list), 'E': set(ev_list)}
    for path in docs:
        text = path.read_text(encoding='utf-8')
        for ident in set(re.findall(r'\b[RET]\d{3}\b', text)):
            if ident not in sets[ident[0]]:
                errors.append(f'{path.relative_to(ROOT)}: undefined ID {ident}')
    with (ROOT / 'docs/acceptance-matrix.csv').open(newline='', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    matrix_ids = [row['requirement_id'] for row in rows]
    check(len(matrix_ids) == len(set(matrix_ids)), 'duplicate requirement in acceptance matrix')
    check(set(matrix_ids) == sets['R'], 'acceptance matrix does not cover exactly all requirements')
    for row in rows:
        tests = row['test_ids'].split()
        check(bool(tests) and set(tests) <= sets['T'], f"matrix invalid tests for {row['requirement_id']}")
    with (ROOT / 'docs/traceability.csv').open(newline='', encoding='utf-8') as f:
        trace = list(csv.DictReader(f))
    trace_ids = [row['requirement_id'] for row in trace]
    check(len(trace_ids) == len(set(trace_ids)) and set(trace_ids) == sets['R'],
          'architecture traceability must cover exactly all requirements once')
    matrix_by_id = {row['requirement_id']: row for row in rows}
    adr_ids = set()
    for path in (ROOT / 'docs/decisions').glob('*.md'):
        adr_ids.update(re.findall(r'\bADR-\d{3}\b', path.read_text()))
    for row in trace:
        req = row['requirement_id']
        check(set(row['decision_ids'].split()) <= adr_ids, f'traceability unknown ADR: {req}')
        check(set(row['mark1_evidence_ids'].split()) <= sets['E'], f'traceability unknown evidence: {req}')
        check(req in matrix_by_id and row['planned_test_ids'] == matrix_by_id[req]['test_ids'],
              f'traceability test mapping differs: {req}')
        check(req in matrix_by_id and row['status'] == matrix_by_id[req]['status'],
              f'traceability status differs: {req}')
        for item in row['specification_paths'].split():
            target = (ROOT / item).resolve()
            check(target.is_relative_to(ROOT) and target.is_file(), f'traceability missing path: {item}')
    counts['traceability rows'] = len(trace)
    counts['IDs R/T/E'] = f'{len(req_list)}/{len(test_list)}/{len(ev_list)}'

    # Scan distributable text only; public RFC test key is intentionally permitted.
    scan = [*docs, *ROOT.glob('docs/**/*.json'), *ROOT.glob('docs/**/*.csv'), *ROOT.glob('specs/**/*.json')]
    for path in scan:
        text = path.read_text(encoding='utf-8')
        if re.search(r'/(?:Users|home)/[^/\s]+(?:/|\b)', text):
            errors.append(f'{path.relative_to(ROOT)}: absolute user path')
        if re.search(r'-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b', text):
            errors.append(f'{path.relative_to(ROOT)}: possible secret')
        for addr in re.findall(r'(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])', text):
            try:
                ip = ipaddress.ip_address(addr)
                if ip in ipaddress.ip_network('10.0.0.0/8') or ip in ipaddress.ip_network('172.16.0.0/12') or ip in ipaddress.ip_network('192.168.0.0/16'):
                    errors.append(f'{path.relative_to(ROOT)}: private IPv4 literal')
            except ValueError:
                pass
    counts['privacy-scanned files'] = len(scan)
    if errors:
        print('FAILED:')
        for error in errors:
            print(' -', error)
        print('Checks:', ', '.join(f'{k}={v}' for k, v in counts.items()))
        return 1
    print('PASS:', ', '.join(f'{k}={v}' for k, v in counts.items()))
    print('Offline document/fixture checks only; not a production implementation or runtime security test.')
    return 0

if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        print(f'FAILED: validator could not complete: {type(exc).__name__}: {exc}', file=sys.stderr)
        sys.exit(1)
