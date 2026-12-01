"""One reproducible command; all account tests use synthetic local services."""
import os
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
SITE=ROOT/'site' if (ROOT/'site'/'app.js').exists() else ROOT
TESTS=Path(__file__).resolve().parent
os.environ.setdefault('PYTHONUTF8','1')
commands=[['node','--check',str(path)] for path in sorted(SITE.glob('*.js'))]
commands += [['node',str(TESTS/'planner_checks.mjs')]]
commands += [['node',str(TESTS/'database_checks.mjs')],['node','--disable-warning=ExperimentalWarning',str(TESTS/'function_checks.mjs')]]
commands += [['node','--disable-warning=ExperimentalWarning',str(TESTS/'deletion_function_checks.mjs')]]
commands += [[sys.executable,str(TESTS/name)] for name in ['accounts_checks.py','onboarding_checks.py','gym_checks.py','mobile_home_checks.py','nutrition_recovery_checks.py','deletion_browser_checks.py','experience_checks.py','browser_checks.py']]
for command in commands:
    print('RUN',' '.join(command),flush=True)
    subprocess.run(command,cwd=ROOT,check=True)
print('PASS all repeatable checks',flush=True)
