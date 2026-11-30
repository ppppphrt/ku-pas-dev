"""Import General Education catalogue XLSX faithfully, without pretending courses are open this term.

Invocation: SOURCE_XLSX=/input/gened.xlsx python import_gened.py
Uses stdlib workbook parser already in scripts/import_xlsx.py and PostgreSQL psql CLI.
"""
import csv
import hashlib
import io
import math
import os
import pathlib
import re
import subprocess
import tempfile
from import_xlsx import rows

FIELDS = ("csubject_id","subject_code","subject_name_th","subject_name_en","start_year",
          "teacher_code","competency_ids","comp_weights","gelo_ids")

def validate(raw, source_rows=None):
    workbook_rows = list(rows(raw) if source_rows is None else source_rows)
    if not workbook_rows:
        raise ValueError("empty workbook")
    header = [workbook_rows[0][1].get(i,"").strip() for i in range(len(FIELDS))]
    if tuple(header)!=FIELDS:
        raise ValueError("unexpected gened.xlsx headers: "+repr(header))
    output=[]
    seen_id=set()
    seen_code=set()
    for excel_row, cells in workbook_rows[1:]:
        cells = [str(cells.get(i,"")).strip() for i in range(len(FIELDS))]
        if not any(cells): continue
        if any(not v for v in cells):
            raise ValueError("required data missing on workbook row "+str(excel_row))
        cid, code, th, en, year, teacher, competencies, weights, gelos=cells
        if not cid.isdigit() or not year.isdigit() or not (2400 <= int(year) <= 2700):
            raise ValueError("invalid catalogue id/year at row "+str(excel_row))
        if cid in seen_id or code in seen_code:
            raise ValueError("duplicate csubject_id or subject_code at row "+str(excel_row))
        seen_id.add(cid);seen_code.add(code)
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}",code):
            raise ValueError("invalid subject_code at row "+str(excel_row))
        comp_list=competencies.split(",")
        weight_list=weights.split(",")
        qa_status="valid"
        qa_note=""
        try:
            scores=[float(x.strip()) for x in weight_list]
            if (len(scores)!=len(comp_list) or
                abs(sum(scores)-100)>0.00001 or
                any(not math.isfinite(x) or x<0 or x>100 for x in scores)):
                qa_status="review_required"
                qa_note="competency_weights_not_100_or_mismatched"
        except ValueError:
            qa_status="review_required"
            qa_note="invalid_competency_weights"
        output.append([excel_row,*cells,qa_status,qa_note])
    if not output:raise ValueError("no course rows")
    return output

def csv_source_rows(raw):
    table=list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    for source_row, record in enumerate(table,1):
        if len(record) != len(FIELDS):
            raise ValueError("invalid number of CSV columns on row "+str(source_row))
        yield source_row, dict(enumerate(record))

def psql(script):
    result=subprocess.run(["psql","-X","-v","ON_ERROR_STOP=1","-q"],input=script,text=True,
                          stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError("PostgreSQL import rejected; check connection/schema and migration")
    return result.stdout

def main():
    source_csv=os.environ.get("SOURCE_CSV")
    path=pathlib.Path(source_csv or os.environ.get("SOURCE_XLSX","/input/gened.xlsx"))
    if not path.is_file():raise ValueError("GenEd source file missing")
    raw=path.read_bytes()
    digest=hashlib.sha256(raw).hexdigest()
    values=validate(raw, csv_source_rows(raw)) if source_csv else validate(raw)
    if "--check-only" in __import__("sys").argv:
        print("GENED_VALIDATED", {"filename":path.name, "rows":len(values),
              "review_required":sum(x[-2]=="review_required" for x in values), "published":False})
        return
    with tempfile.TemporaryDirectory() as tmp:
        csvpath=pathlib.Path(tmp)/"gened_course_versions.csv"
        with csvpath.open("w",newline="",encoding="utf-8") as f:
            writer=csv.writer(f)
            for row in values:writer.writerow([digest,*row])
        # A transaction ensures no partial publication or partial batch.
        statement = """BEGIN;
CREATE TEMP TABLE stage_gened (
 source_sha char(64), source_row integer, csubject_id bigint, subject_code text,
 subject_name_th text, subject_name_en text, start_year smallint, teacher_code text,
 competency_ids text, comp_weights text, gelo_ids text, qa_status text, qa_note text
);
"""
        statement += "\\copy stage_gened FROM '"+str(csvpath)+"' WITH (FORMAT csv);\n"
        statement += ("INSERT INTO gened.source_batches(sha256,filename,total_rows) VALUES "
            "('"+digest+"','"+path.name.replace("'", "''")+"',"+str(len(values))+") ON CONFLICT(sha256) DO NOTHING;\n")
        statement += """INSERT INTO gened.course_versions
(source_sha,source_row,csubject_id,subject_code,subject_name_th,subject_name_en,
start_year,teacher_code,competency_ids,comp_weights,gelo_ids,qa_status,qa_note)
SELECT * FROM stage_gened ON CONFLICT(source_sha,csubject_id) DO NOTHING;
COMMIT;
"""
        psql(statement)
    flagged=sum(x[-2]=="review_required" for x in values)
    print("GENED_IMPORT",{"source_sha256":digest,"rows":len(values),
          "review_required":flagged,"published":False})
    if flagged:
        print("Review weight anomalies before approving source batch; nothing auto-published.")

if __name__=="__main__":
    main()
