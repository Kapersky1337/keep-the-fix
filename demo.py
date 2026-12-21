"""Build the self-contained public-data demonstration."""
import json
from pathlib import Path
from symbolic import learn,challenge,OPS

HERE=Path(__file__).parent
data=json.loads((HERE/'demo-data.json').read_text())
report=json.loads((HERE/'report.json').read_text())
samples=[(v[1],k,v[0]) for k,v in data['samples'].items()]
rules=learn([(a,b) for _,a,b in samples])
assert [list(p) for p in rules]==[v['rule'] for v in report['programs']]
assert challenge(rules)==report['discriminating_probe']
assert len(samples)==32 and len(OPS)==39 and len(rules)==4
assert report['distinct_test_inputs']==63791 and all(v['test_errors']==0 for v in report['programs'])
assert report['column_groups']['Artist Nationality']['new_arity_aligned']==42888
assert report['column_groups']['Constituent ID']['after_mismatch']==93449
assert data['bench']==dict(names='Tiffany Studios|Louis Comfort Tiffany',nat=['American',' |American'],code=['162541|162542','16254116254'])
body=(HERE/'page.template').read_text().replace('@@DATA@@',json.dumps(samples,separators=(',',':')).replace('<','\\u003c'))
(HERE/'index.html').write_text(body)
