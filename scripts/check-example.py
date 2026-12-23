"""Check the running Mac example against the original CSV and its government feeds. Read-only."""
import argparse, csv, hashlib, io, json, math, statistics
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("origin", nargs="?", default="http://127.0.0.1:5187")
args = parser.parse_args()
origin = args.origin.rstrip("/")
def fetch(action, **query):
    url = origin + "/api/lab?" + urlencode({"action": action, **query})
    with urlopen(url, timeout=45) as response:
        return response.read()
def data(action, **query):
    return json.loads(fetch(action, **query))
files = data("datasets")["datasets"]
sample = next(f for f in files if f["name"] == "star_eye_data 11.csv" and f["owner_id"] == "stargaze-reference")
original = (Path(__file__).resolve().parents[1] / "data/reference.csv").read_bytes()
assert fetch("raw", id=sample["id"]) == original
records = list(csv.DictReader(io.StringIO(original.decode("utf-8-sig"))))
assert len(records) == sample["row_count"] == 567
geotagged = [r for r in records if r["latitude"] and r["longitude"] and (float(r["latitude"]), float(r["longitude"])) != (0., 0.)]
assert len(geotagged) == sample["mapped_count"] == 508
usable = [r for r in geotagged if r["status"]=="OK" and float(r["gps_hdop"])<=5 and int(r["gps_fix_age_ms"])<=2000 and int(r["gps_satellites"])>=4 and all(float(r[k])<65535 for k in r if k.startswith("f") and k.endswith("nm"))]
report = data("insights",date="2026-08-15",hourStart=20,hourEnd=24,dataset=sample["id"])
assert report["measurability"]["total"] == len(records)
assert report["quality"]["missing_location_time"] == len(records)-len(geotagged)
snapshot = data("snapshot",date="2026-08-15",hourStart=20,hourEnd=24,dataset=sample["id"])
eligible = [r for r in snapshot["observations"] if r["ambient_status"]=="eligible"]
assert len(usable) == 482 and snapshot["field"]["transients"] == 22
assert report["measurability"]["usable_in_slice"] == len(eligible) == 460
assert math.isclose(report["environment"]["lux"]["median"],statistics.median(r["lux"] for r in eligible))
for metric,key in [("temperature","temperature_c"),("humidity","humidity_percent")]:
    assert math.isclose(report["environment"][metric]["median"],statistics.median(float(r[key]) for r in usable))
assert report["changes"]["status"] == "insufficient_data"
assert report["validation"]["tested"] > 0
candidates = report["next"]["candidates"]
assert 0 < len(candidates) <= 10 and all(0 <= c["score"] <= 100 for c in candidates)
assert all(c["nearest_m"] > 120 for c in candidates if c["reason"]=="Coverage gap" and c["nearest_m"] is not None)
weather = data("government", date="2026-08-15")
assert len(weather["power"]["hourly"]) == 48 and weather["hko"]["stations"]
assert report["context"]["matched_sensor_rows"] == 482
assert report["official"]["municipal_bulletin"]["periods"][0]["year_2025"] == .75
sat = data("satellite",date="2026-08-15")
assert sat["night"]["summary"]["accepted"] == 16 and sat["day"]["summary"]["accepted"] == 0
assert report["satellite"]["rows_on_reported_clear_sky_dates"]==0
assert weather["shenzhen"]["status"] in ["access_required","connected_reuse_review_required","no_matching_observations","unavailable"]
print(json.dumps({"verified_at":datetime.now(timezone.utc).isoformat(),"origin":origin,"passed":True,
  "field_file":{"name":sample["name"],"sha256":hashlib.sha256(original).hexdigest(),"source_rows":len(records),"mapped":len(geotagged),"acquisition_usable":len(usable),"ambient_eligible":len(eligible),"ambient_holdout":snapshot["field"]["validation"]},
  "analyses":{"coverage_cells":report["measurability"]["distinct_20m_sites"],"median_lux":report["environment"]["lux"]["median"],"change":report["changes"]["status"],"next_visits":len(candidates),"top":candidates[0],"tested_lux_targets":report["validation"]["tested"],"idw_mae_lux":report["validation"]["idw_mae_lux"],"ridge_mae_lux":report["validation"]["ridge_mae_lux"]},
  "government":{"nasa_power":weather["power"]["status"],"matched_hours":report["context"]["matched_hours"],"hko":weather["hko"]["status"],"hko_observed_at":weather["hko"]["observed_at"],"shenzhen_station":weather["shenzhen"]["status"],"citywide_2025_intensity_c":.75,"modis":sat["status"],"accepted_night_pixels":16,"accepted_day_pixels":0,"clear_sky_date_matches":0}},indent=2))
