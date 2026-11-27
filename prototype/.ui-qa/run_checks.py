"""Run existing browser checks with a temporary localhost server."""
import json
import subprocess
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
results = []
with (root / '.ui-qa/server.log').open('w') as log:
    server = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=root, stdout=log, stderr=log)
    try:
        time.sleep(1)
        assert server.poll() is None, 'HTTP server failed to start'
        for script in ('check.py', 'mobile.py'):
            run = subprocess.run([sys.executable, str(root / '.ui-qa' / script)], cwd=root, capture_output=True, text=True)
            output = run.stdout + run.stderr
            (root / '.ui-qa' / (script + '.log')).write_text(output, encoding='utf-8')
            results.append({'script': script, 'exit_code': run.returncode, 'pageerror': 'PAGEERROR' in output})
            print(script, run.returncode, output, flush=True)
    finally:
        server.terminate()
        server.wait(timeout=10)
        print('HTTP server stopped', flush=True)
(root / '.ui-qa/check-results.json').write_text(json.dumps(results, indent=2))
assert all(r['exit_code'] == 0 and not r['pageerror'] for r in results), results
