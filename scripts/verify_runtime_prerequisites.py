from pathlib import Path
import json
import re
import sys
from verify_ci_source import git, tree_files, source_identity, IntegrityError

def require(condition, message):
    if not condition:
        raise IntegrityError(message)

def verify(root):
    progress = json.loads((root / 'plans/progress.json').read_text())
    phases = {row['id']: row for row in progress['commits']}
    checked = []
    for number in range(1, 6):
        phase = f'C{number:02d}'
        row = phases.get(phase, {})
        path = f'docs/evidence/{phase}.json'
        require(row.get('status') == 'verified' and path in row.get('evidence', []), phase + ': missing verified prerequisite')
        evidence = json.loads((root / path).read_text())
        revision = evidence.get('verified_git_commit', '')
        require(re.fullmatch(r'[a-f0-9]{40}', revision), phase + ': invalid tested commit')
        require(evidence.get('commit_id') == phase and evidence.get('passed') is True and evidence.get('planning_template') is False, phase + ': invalid acceptance')
        require(evidence.get('commands') and all(c.get('exit_code') == 0 for c in evidence['commands']), phase + ': missing passing commands')
        git(root, 'merge-base', '--is-ancestor', revision, 'HEAD')
        historical = tree_files(root, revision)
        identity = source_identity(historical)
        tree = git(root, 'rev-parse', revision + '^{tree}').decode().strip()
        require(tree == evidence.get('verified_git_tree') and identity == evidence.get('source_identity') == row.get('source_identity'), phase + ': source binding mismatch')
        fixtures = evidence.get('fixture_sha256', {})
        require(evidence.get('fixture_license') == 'Apache-2.0' and bool(fixtures), phase + ': missing fixture provenance')
        for name, digest in fixtures.items():
            require(name in historical and historical[name]['sha256'] == digest, phase + ': historical fixture mismatch ' + name)
        checked.append({'id': phase, 'commit': revision, 'tree': tree, 'source_identity': identity, 'fixtures': len(fixtures)})
    review = json.loads((root / 'docs/reviews/C05.json').read_text())
    require(review.get('passed') is True and review.get('review_id') == 'CR-01' and review.get('commit_id') == 'C05', 'CR-01 missing')
    require(review.get('reviewed_git_commit') == checked[-1]['commit'] and review.get('source_identity') == checked[-1]['source_identity'], 'CR-01 source mismatch')
    require(review.get('critical_high_unresolved') == 0 and all(f.get('status') == 'resolved' for f in review.get('findings', []) if f.get('severity') in ('critical', 'high')), 'CR-01 unresolved findings')
    return {'scope': 'C06 historical prerequisite source binding', 'passed': True, 'phases': checked, 'review': 'CR-01'}

if __name__ == '__main__':
    try:
        print(json.dumps(verify(Path(__file__).resolve().parents[1])))
    except (IntegrityError, OSError, ValueError, KeyError, TypeError) as error:
        print('RUNTIME PREREQUISITES FAILED: ' + str(error), file=sys.stderr)
        sys.exit(1)
