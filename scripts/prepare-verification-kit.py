"""Build the blind, offline field kit from the frozen Shenzhen example."""
import csv
import io
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
frozen = json.loads((root / 'data/block-example.json').read_text())['frozen']
sites = [{k: p[k] for k in ['id', 'label', 'kind', 'latitude', 'longitude']}
         for p in frozen['checkpoints']]
plan = dict(format='star-gaze-checkpoints-v1', name=frozen['name'], center=frozen['center'],
            radius_m=frozen['radius_m'], tolerance_lx=frozen['matching']['tolerance_lx'], checkpoints=sites)
sheet = io.StringIO(newline='')
writer = csv.writer(sheet)
writer.writerow(['checkpoint_id', 'timestamp', 'latitude', 'longitude', 'lux', 'meter_id',
                 'calibration_ref', 'height_m', 'orientation', 'planned_label',
                 'outdoor_setting', 'planned_latitude', 'planned_longitude', 'notes'])
for p in sites:
    writer.writerow([p['id'], *[''] * 8, p['label'], p['kind'], p['latitude'], p['longitude'], ''])
instructions = """# Star Gaze outdoor block field kit

1. The five Shenzhen locations in checkpoint-plan.json are candidates. Walk the route, confirm the outdoor settings and access, and adjust the points in “Plan a block check” before the trial. If you change points, export a fresh blind sheet and checkpoint plan. Give the meter observer the sheet and route only.
2. Synchronize the survey device, meter and observer clocks. Record the drive sensor ID, calibration and mounting height. Keep both instruments level and facing upward. Record the drive and independent reference measurements on the same pass. Save the original sensor CSV. The system uses a 15 m checkpoint radius, 15 minutes from a nearby eligible drive observation and a 0.25 m height difference.
3. On the sheet, fill the actual coordinates, timestamp including UTC offset, lux, meter ID, calibration record, height and orientation. For a level upward meter enter upward_horizontal. Record changing conditions in notes. Use separate rows for repeated observations and leave skipped sites out of the import. Retain the original sheet.
4. Keep the reference results with the observer. Upload the drive, open “Plan a block check,” import the saved plan and select that drive, date and hours. Set the mount and revisit threshold, then freeze and export the report. Only then release the reference sheet to the analyst. Import the completed CSV and compare errors and next visits. A later survey needs a new freeze against that survey’s drive.
5. For the headlight trial, park at a permitted location with a stationary sensor. Log a continuous real sensor trace. A separate observer records start, end and on/off for both brief and sustained events, for at least three cycles. Record exact times including zone. Keep at least two sensor readings before and after each scored interval. Use intervals with no overlap. Preserve both original files and upload them together.
6. Repeat sites above the frozen tolerance. If the map lacks coverage, extend the drive. To share a study, release the source campaign through the contributor workflow, then reopen and submit the original frozen report for review. The contributor and pending reviewer can download the original uploaded evidence. A public reader can see the released report.

The historical pilot has zero independent meter measurements. This kit contains candidate locations and blank forms. Measurements collected now belong to the new survey date. The gradient estimates outdoor illuminance. Indoor lighting and visitor counts need separate observations.
"""
target = root / 'public/downloads/StarGaze-block-field-kit.zip'
target.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(target, 'w', ZIP_DEFLATED) as out:
    out.writestr('00-OPEN-FIRST.md', instructions)
    out.writestr('checkpoint-plan.json', json.dumps(plan, indent=2) + '\n')
    out.writestr('blind-checkpoints.csv', sheet.getvalue())
    out.writestr('headlight-event-log.csv', 'start,end,state\r\n')
    out.writestr('parked-sensor-template.csv', 'timestamp,latitude,longitude,lux\r\n')
with ZipFile(target) as check:
    assert check.testzip() is None
    assert all(row['lux'] == row['timestamp'] == '' for row in csv.DictReader(io.StringIO(check.read('blind-checkpoints.csv').decode())))
    assert 'prediction' not in check.read('checkpoint-plan.json').decode()
print(target)
