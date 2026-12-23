"""Check the real tunnel supervisor with deterministic registration and expiry messages."""
import json, os, subprocess, tempfile, time
from pathlib import Path

runner=Path(__file__).resolve().parents[1]/'operator/test-flight.mjs'
with tempfile.TemporaryDirectory(prefix='stargaze-tunnel-test-') as tmp:
    root=Path(tmp)
    stub=root/'cloudflared'
    stub.write_text("""#!/bin/sh
echo "| https://registered-test.trycloudflare.com |" >&2
while [ ! -e "$FLIGHT_TEST/register" ]; do sleep .1; done
echo "INF Registered tunnel connection connIndex=0" >&2
while [ ! -e "$FLIGHT_TEST/expire" ]; do sleep .1; done
echo "ERR Unauthorized: Tunnel not found" >&2
exec sleep 60
""")
    stub.chmod(0o700)
    p=subprocess.Popen(['node',str(runner),str(stub),tmp],env={**os.environ,'FLIGHT_TEST':tmp},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    public=root/'public-test-flight-url.txt'
    try:
        time.sleep(.3)
        assert not public.exists()
        (root/'register').touch()
        for _ in range(60):
            if public.exists(): break
            time.sleep(.1)
        assert public.read_text().strip()=='https://registered-test.trycloudflare.com'
        assert public.stat().st_mode&0o077==0
        (root/'expire').touch()
        assert p.wait(timeout=6)==1 and not public.exists()
    finally:
        if p.poll() is None:
            p.terminate()
            p.wait(timeout=8)
print(json.dumps({'passed':True,'checks':['Waits for registration','Stores the exact HTTPS address privately','Revocation clears the address and exits for launchd to relaunch']}))
