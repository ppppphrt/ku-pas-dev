import csv,hashlib,io,os,pathlib,subprocess,tempfile,xml.etree.ElementTree as ET,zipfile,re
N='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
SPEC={'subjects.xlsx':('catalog.subjects_raw','subject_code subject_name_th subject_name_en campus_name_th faculty_name_th edulevel_name_th credit subject_type subject_desc_th subject_desc_en'.split()),'sections.xlsx':('catalog.sections_raw','section_id subject_code section_code campus_name_th faculty_name_th edulevel_name_th total_seat total_registered'.split()),'schedules.xlsx':('catalog.schedules_raw','section_id time_from time_to mon tue wed thu fri sat sun'.split()),'enrollments.xlsx':('restricted.enrollments_raw',['student_code','section_id'])}
def rows(raw):
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  ss=[]
  if 'xl/sharedStrings.xml' in z.namelist():
   for _,e in ET.iterparse(z.open('xl/sharedStrings.xml'),events=('end',)):
    if e.tag==N+'si':ss.append(''.join(t.text or '' for t in e.iter(N+'t')));e.clear()
  sheet=next(n for n in z.namelist() if re.fullmatch(r'xl/worksheets/sheet[0-9]+.xml',n))
  for _,e in ET.iterparse(z.open(sheet),events=('end',)):
   if e.tag!=N+'row':continue
   row={}
   for c in e.findall(N+'c'):
    letters=re.match('[A-Z]+',c.get('r',''))
    if not letters:continue
    ix=0
    for char in letters.group():ix=ix*26+ord(char)-64
    v=c.find(N+'v');inline=c.find(N+'is')
    value=v.text if v is not None else ''.join(x.text or '' for x in inline.iter(N+'t')) if inline is not None else ''
    if c.get('t')=='s' and value is not None:value=ss[int(value)]
    row[ix-1]=value or ''
   yield int(e.get('r','0')),row
   e.clear()
def run(sql):
 return subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1','-A','-t','-q'],input=sql,text=True,check=True,capture_output=True).stdout.strip()
def main():
 path=pathlib.Path(os.environ.get('SOURCE_ZIP','/input/source.zip'))
 if not path.is_file():raise ValueError('Place source ZIP at data/source.zip')
 sha=hashlib.sha256(path.read_bytes()).hexdigest()
 if run("SELECT count(*) FROM ingestion.batches WHERE sha256='"+sha+"'")=='1':
  print('Already imported',sha);return
 with zipfile.ZipFile(path) as z,tempfile.TemporaryDirectory() as td:
  if set(z.namelist())!=set(SPEC):raise ValueError('ZIP must contain exactly four expected XLSX files')
  copies=[];counts={}
  for name,(table,headers) in SPEC.items():
   target=pathlib.Path(td)/(name+'.csv');count=0
   with target.open('w',encoding='utf8',newline='') as f:
    w=csv.writer(f)
    for line,cells in rows(z.read(name)):
     vals=[cells.get(i,'') for i in range(len(headers))]
     if line==1:
      if vals!=headers:raise ValueError('Unexpected headers in '+name)
     else:w.writerow([sha,line,*vals]);count+=1
   copies.append((table,headers,target));counts[name]=count
  q=['BEGIN;', "INSERT INTO ingestion.batches(sha256,source_name) VALUES ('"+sha+"','source.zip');"]
  for table,headers,target in copies:
   q.append('\\copy '+table+' (sha256,source_row,'+','.join(headers)+") FROM '"+str(target)+"' WITH (FORMAT csv, NULL '\\N');")
  q.append('COMMIT;')
  run('\n'.join(q)+'\n')
  print('IMPORTED',sha,counts)
if __name__=='__main__':main()
