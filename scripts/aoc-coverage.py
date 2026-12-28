"""Read-only coverage audit of saved extraction evidence; no reference values used."""
import argparse,json,collections
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('evidence',type=Path,help='Directory containing saved *-result JSON files')
args=parser.parse_args()
base=ROOT/'backend/app/pipeline'
fields=json.loads((base/'aoc_inventory.json').read_text())
sources=json.loads((base/'aoc_source_registry.json').read_text())
assert [r['id'] for r in fields]==[r['id'] for r in sources]==list(range(1,565))
found=collections.defaultdict(list)
for name in ('xlsx','docx','s'):
 p=args.evidence/(name+'-result')
 if not p.exists(): continue
 data=json.loads(p.read_text())
 for row in [c['evidence'] for c in data['c']]+data['extra']['supplemental']:
  n=row.get('inventoryId')
  if isinstance(n,int) and 1<=n<=564 and row.get('location') and row.get('value') not in (None,''):
   found[n].append(str(row['value']))
rows=[]
for field,source in zip(fields,sources):
 vals=set(found[field['id']]); status='missing_or_unresolved' if not vals else 'multiple_raw_values_review' if len(vals)>1 else 'evidence_present_unverified'
 rows.append({**field,**source,'status':status,'evidenceCount':len(found[field['id']])})
print(json.dumps({'counts':dict(collections.Counter(r['status'] for r in rows)),'fields':rows},indent=2,ensure_ascii=False))
