# KU-PAS MVP

## Public demo บน Vercel

รวมงาน GE Chat, ไทย/อังกฤษ และ UI ล่าสุดเข้า `main` แล้ว ตั้งค่า deploy จากราก repository ตาม [คู่มือ Vercel demo](docs/VERCEL-DEMO.md) เปิดฟีเจอร์หลักแบบ Guest และเก็บตารางใน browser โดยปิดบัญชีเฉพาะ public demo


## รัน KU-PAS กับ PostgreSQL ของเราเอง

รันจากราก repo บนเครื่องหรือเซิร์ฟเวอร์ที่ติดตั้ง Docker Compose

```bash
cp .env.self-host.example .env
# ใส่รหัสผ่านสองค่าแยกกันใน .env
docker compose up --build -d --wait
```

เปิด [http://127.0.0.1:8000](http://127.0.0.1:8000) แอปและ PostgreSQL อยู่ใน Compose ชุดเดียวกัน ฐานเก็บใน Docker volume และแอปอ่านด้วยบัญชีเฉพาะสำหรับแค็ตตาล็อก เมื่อเริ่มจากฐานว่าง ระบบนำข้อมูลบางเขนและสมรรถนะ GE ที่ยืนยันแล้วใน repo เข้า PostgreSQL ให้อัตโนมัติ หากมีค่าดัชนี GE ส่วนตัวเดิม ให้ใส่ `KU_GE_MASTER_NAMES_GZIP_B64` ใน `.env` เพื่อให้ค้นชื่อวิชาที่มีเฉพาะในทะเบียนได้ด้วย

ชุดนี้เปิดเว็บที่ loopback ของเครื่องที่รัน ตรวจการเชื่อมที่ `/api/metadata` ซึ่งแสดง `catalog_backend: db_main` หากต้องให้ผู้อื่นใช้ผ่านอินเทอร์เน็ต ให้รันชุดนี้บนเซิร์ฟเวอร์ของเราและเปิดทางผ่าน HTTPS proxy ข้อมูลตั้งต้นอ้างอิงชุด KU Drive ที่มีอยู่และยังไม่ระบุภาคเรียนปัจจุบัน

## GE Chat — branch `gened-regis`

ดับเบิลคลิก `run-chat.command` หรือเปิดด้วย `./run-local.command --keyword-only` แล้วเข้า **GE Chat** หรือ `http://127.0.0.1:5173/chat` ใช้แชทค้นหาจากความสนใจ รหัสวิชา กลุ่มสาระ 64 / สมรรถนะ 67 วันและช่วงเวลาที่ว่าง พร้อมเลือกหมู่ลงใน Timetable Planner เดิม ระบบตรวจเวลาชนทุกคาบก่อนบันทึก

หน้าแรก `/` เป็น **Chat GE** แล้ว ค้นหารายวิชาแบบเดิมได้ที่ `/courses` และลิงก์ `/chat` เดิมยังใช้ได้

Chat GE รองรับ LLM ทั้งการเข้าใจคำถาม/ถามต่อและเขียนคำตอบจากข้อมูลที่ค้นได้ (RAG) เลือกใช้ Ollama บนเครื่องด้วย `CHAT_OLLAMA_MODEL` หรือ hosted API แบบ Chat Completions ด้วย `LLM_API_KEY`, `LLM_MODEL` และ `LLM_BASE_URL` (ค่าเริ่มต้น Typhoon เช่นเดียวกับแนวทางใน ChatBot.zip) ใส่ key และ model ใน `backend/chat.local.toml` ที่เตรียมไว้ได้โดยตรง (ไม่เข้า Git) หรือ export ตัวแปรก่อนรัน ระบบไม่อ่าน `.env` อัตโนมัติและไม่ดาวน์โหลดโมเดลเอง หากยังไม่ตั้งค่า LLM จะใช้การค้นหาตามกฎ หาก API ไม่พร้อมหรือคำตอบไม่ผ่าน validation จะใช้คำตอบสำรองพร้อมแสดงสถานะจริง

การค้นหาครอบคลุม catalog บางเขนทั้งวิชาที่มีและไม่มีใน GE export แยกป้าย GE ยืนยัน/จำลอง/ยังไม่ยืนยัน และเลือกเฉพาะ GE ยืนยันได้ ใช้ข้อมูลดิบร่วมกับ embeddings ของระบบเดิมเมื่อโมเดล semantic พร้อม โดยตรวจวัน/เวลา และเวลาชนจาก snapshot ก่อนส่งเฉพาะผลที่ค้นได้ให้ LLM ไม่ส่งฐานข้อมูลทั้งหมด ดู [คู่มือ Chat GE และการตั้งค่า LLM](docs/CHAT-GE-LLM.md) สำหรับการเปิดใช้งาน ขอบเขตข้อมูล และข้อจำกัดการทดสอบ

ข้อมูลรายวิชา/หมู่/เวลา/จำนวนรับ/จำนวนลงทะเบียนมาจาก KU Drive snapshot เดิม ตรวจ SHA-256 เทียบไฟล์ต้นทางทั้ง 3 ไฟล์เมื่อ 24 ต.ค. 2569 แล้วตรงกัน ภาคเรียนปัจจุบันยังยืนยันไม่ได้ ข้อมูล GE และการเปิดสอนใน `backend/data/gened.json` เป็น **ข้อมูลจำลอง** 84 รายการรหัสวิชา (หลายเวอร์ชันของ 24 รหัสฐาน) และ 307 หมู่ ไม่ครอบคลุม GE ทั้งหมด ป้ายจำลองปรากฏทั้งระดับรายวิชาและหมู่เรียน แยกจำนวนที่นั่งจริงจาก snapshot กับจำนวนที่นั่งจำลอง และไม่ยืนยันสิทธิ์เฉพาะบุคคลจากประเภทภาคเพียงอย่างเดียว การเพิ่มตารางคือการวางแผน ไม่ได้ลงทะเบียนกับ MY.KU

ดู [คู่มือข้อมูลและการนำเข้า](docs/GENED-REGIS.md) สำหรับแทน mock ด้วย export จริง

ระบบค้นหารายวิชาและจัดตารางเรียนสำหรับทดลองบนเครื่อง ใช้ข้อมูลรายวิชา หมู่เรียน และเวลาเรียนจาก KU Drive ที่ผู้ใช้ให้มา ไม่ต้องเชื่อม GitHub เพื่อเปิดแอป

## เปิดใช้งานบน Mac เครื่องนี้

เปิด Terminal ในโฟลเดอร์นี้ แล้วเรียก:

```bash
./run-local.command
```

รอข้อความ `Ready: http://127.0.0.1:5173/` แล้วเปิด URL ดังกล่าว กด Ctrl+C ใน Terminal เพื่อหยุดทั้ง frontend/backend

ตัวเปิดใช้ Python environment ที่เตรียมไว้ในงานนี้ได้ หากเปิดจากเครื่องอื่นจะสร้าง `.venv` และติดตั้ง dependencies ภายในโฟลเดอร์โปรเจกต์ ใช้ Python 3.12+ การเปิด AI ครั้งแรกต้องดาวน์โหลดโมเดลและสร้าง embeddings อาจใช้เวลาหลายนาที หลังจากนั้นใช้ cache เดิมได้

ถ้าต้องการเริ่มค้นหาด้วยรหัส/ชื่อและจัดตารางโดยไม่รอ AI:

```bash
./run-local.command --keyword-only
```

Windows/Linux ใช้ `python run_local.py` หรือ `python3 run_local.py` ได้ ตัวเปิดและ frontend build ที่แนบมาไม่ต้องใช้ Node.js

ถ้าพอร์ต 5173 หรือ 8000 ถูกใช้งานอยู่ ให้หยุดแอปเก่าก่อน ระบบไม่ปิดโปรแกรมอื่นให้เอง

## ทดลองฟีเจอร์หลัก

1. ค้นหารหัส `01001241-64` หรือค้นหาชื่อวิชา
2. กรองคณะ หน่วยกิต วัน และช่วงเวลา แล้วกด **Apply filters** ทุกคาบในหมู่ที่ตรงเงื่อนไขต้องอยู่ในวัน/เวลาที่อนุญาต
3. เปิด **Details and section selection** เลือกหมู่ที่มีตารางครบ แล้วกด **Add selected section**
4. เปิด **Timetable Planner** ตรวจจำนวนวิชา หน่วยกิต และคาบเรียน รีเฟรชหน้าเพื่อทดสอบการบันทึก
5. ตัวอย่างคาบชน: วิชา `01001241-64` หมู่ 400 และ `01001251-64` หมู่ 1 ต่างเรียนวันพุธ 09:00–12:00 ระบบเตือนและไม่เพิ่มวิชาที่ชน
6. ลบรายวิชาด้วย **Remove** หรือกด **Clear timetable** และยืนยันเพื่อล้างทั้งหมด

Guest ใช้งานฟีเจอร์หลักได้ทันทีและบันทึกใน browser บัญชีที่สมัครผ่านแอปนี้เป็นบัญชี local ไม่ใช่ KU SSO และมีตารางแยกจาก Guest เกณฑ์หน่วยกิต 9–22 เป็นค่าตั้งต้นสำหรับการทดลอง เปลี่ยนได้ด้วย `MIN_CREDITS` / `MAX_CREDITS` และต้องยืนยันกับหลักสูตรจริง

## โครงสร้าง

- `backend/`: FastAPI, schemas, data importer, conflict/credit rules, local accounts, tests
- `frontend/`: React source, tests และ `dist/` ที่ build พร้อมเปิด
- `backend/data/catalog.json.gz`: catalog ที่ join แล้ว ไม่มีข้อมูลนักศึกษา
- `backend/contracts/`: JSON schemas ที่ frontend/backend ใช้ร่วมกัน
- `next-task.md`: สถานะ MVP และงานที่ยังเปิดอยู่
- `docs/BACKLOG.original.md`: backlog เดิมที่ได้รับจากผู้ใช้
- `docs/VERIFICATION.md`: ผลตรวจและข้อจำกัดการทดสอบ

## ข้อมูลและข้อจำกัด

แหล่งข้อมูล: [KU Drive ที่ผู้ใช้ให้มา](https://kudrive.ku.ac.th/index.php/s/s8ccWBcJLGAGDaT) ใช้เฉพาะ `subjects.xlsx`, `sections.xlsx`, `schedules.xlsx` ไม่ได้นำ `enrollments.xlsx` เข้าระบบ

ข้อมูลมี 46,942 วิชา และ 15,639 หมู่เรียน มี 11,535 หมู่ที่มีตารางครบและผ่าน validation ปีการศึกษา/ภาคเรียน ห้องเรียน ภาควิชา และวิชาบังคับก่อนไม่ได้ระบุในต้นทาง จึงแสดงว่าไม่ทราบ หมู่ที่ตารางขาดหรือผิดจะเลือกเพิ่มไม่ได้ ไม่ใช่ตารางเปิดลงทะเบียนปัจจุบันที่ได้รับการยืนยัน

ตัวเลข 12,456 วิชาใน backlog ยังยืนยันไม่ได้ เพราะไม่ได้รับ SRS และกฎนับหลักสูตร ไม่มีการตัดข้อมูลให้ตรงตัวเลขนั้น ดู `backend/data/workbook-validation.json` สำหรับผลตรวจ snapshot ใหม่ ส่วน `validation.json` และ `VALIDATION.md` เป็นผลตรวจ CSV เก่าจาก archive แรก

## พัฒนาหรือทดสอบโค้ด

Backend:

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt -r backend/requirements-dev.txt
cd backend
../.venv/bin/pytest -q
../.venv/bin/ruff check .
```

หากต้องใช้ AI ให้ติดตั้ง `backend/requirements-ai.txt` เพิ่ม ใช้ `requirements-lock.txt` เป็นบันทึก versions ของ environment ที่ทดสอบ

Frontend (Node.js 24 และ pnpm 11):

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm lint
pnpm test
pnpm build
```

ตั้ง `VITE_API_URL` ผ่าน `.env` ได้ตาม `.env.example` และ build ใหม่เมื่อเปลี่ยน URL ส่วน production มี `.env.production.example` ให้แก้ตามปลายทางจริง CORS ของ backend จำกัด localhost เป็นค่าเริ่มต้น

อัปเดตข้อมูลด้วย `python backend/import_ku_data.py /path/to/workbooks --output-dir backend/data` หลังติดตั้ง dependencies แล้ว รายการอ้างอิงหมู่เรียนในตารางผูกกับ dataset version หาก snapshot เปลี่ยน ระบบให้ตรวจ/ล้างตารางเก่าแทนการจับคู่ข้อมูลใหม่โดยเงียบ ๆ

ยังไม่ได้ deploy หรือรับรอง production security/SSO งานประเมิน AI เชิงวิจัยและทดสอบกับนักศึกษาเป็นงานระยะถัดไปตาม `next-task.md`

## Feedback และการตรวจตัวอย่างก่อนเรียนรู้

เพิ่ม feedback ต่อคำตอบพร้อมเหตุผลและความยินยอม หน้าผู้ตรวจ `/feedback/review` ต้องมีรหัสเฉพาะ ผู้ตรวจแก้และอนุมัติตัวอย่างก่อนส่งออก JSONL แยก train/eval ระบบไม่ฝึกโมเดลหรือเขียนฐานความรู้จาก feedback โดยอัตโนมัติ รองรับ PostgreSQL บน Vercel และ SQLite สำหรับทดลอง local ดู [คู่มือ feedback/review](docs/FEEDBACK-REVIEW.md)

### ฐานข้อมูลทะเบียนและรายวิชา GE

ชุด PostgreSQL และตัวนำเข้าอยู่ใน [database/db_main](database/db_main/README.md) ฐานใหม่ที่เปิดด้วย Compose จะสร้างตารางข้อมูลต้นฉบับ ตารางสอน และทะเบียน GE ตามลำดับ หากใช้ volume เดิมที่มีเฉพาะ 001 ให้รัน migration 002 และ 003 ตามเอกสารในโฟลเดอร์ docs ของฐานข้อมูล

นำเข้าทะเบียน GE ด้วย `docker compose --profile import run --rm gened_importer` จากโฟลเดอร์นั้น ส่วนการนำเข้าข้อมูลลงทะเบียนต้องมี source.zip ที่ได้รับอนุญาต ฐาน PostgreSQL แยกจากเว็บ Vercel แชทอ่านเฉพาะดัชนีรหัสและชื่อสองภาษา เมื่อเปลี่ยน CSV ต้นทางให้รัน `python database/db_main/scripts/export_course_names.py` จากรากโครงการแล้วติดตั้งดัชนีที่สร้างใหม่ในระบบที่ได้รับอนุญาต หรือกำหนดตำแหน่งไฟล์ผ่าน KU_GE_MASTER_NAMES ข้อมูลตารางและการเพิ่มหมู่เรียนยังต้องอ้างอิงหมู่เรียนบางเขนที่มีอยู่จริงในชุดข้อมูล

บน Vercel สามารถใส่ดัชนี 3 คอลัมน์ในตัวแปรฝั่งเซิร์ฟเวอร์ `KU_GE_MASTER_NAMES_GZIP_B64` โดยบีบอัดไฟล์ที่ export ด้วย gzip แล้วเข้ารหัส base64 จากนั้น redeploy เพื่อโหลดค่าใหม่ ตัวแปรนี้มีลำดับก่อนการอ่านไฟล์ในเครื่อง
