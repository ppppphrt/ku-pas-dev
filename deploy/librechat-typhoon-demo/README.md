# เดโม LibreChat และ Typhoon สำหรับ KU-PAS

ชุดทดลองบนเครื่องแยกจาก KU-PAS จริง ใช้เฉพาะคำถามตัวอย่าง ไม่มีทะเบียนเรียน ผลการเรียน หรือรหัสนิสิตในชุดทดสอบ

## ซอฟต์แวร์และโมเดลที่เลือก

| ส่วน | รุ่น | ไลเซนส์และต้นทาง |
|---|---|---|
| LibreChat Core | v0.8.9 | [MIT](https://github.com/LibreChat-AI/LibreChat/blob/v0.8.9/LICENSE) |
| FerretDB | 2.7.0 | [Apache-2.0](https://github.com/FerretDB/FerretDB/blob/v2.7.0/LICENSE) |
| DocumentDB และ PostgreSQL | ตาม FerretDB eval 2.7.0 | [MIT](https://github.com/documentdb/documentdb/blob/main/LICENSE) และ [PostgreSQL License](https://www.postgresql.org/about/licence/) |
| Typhoon 2.5 Qwen3 4B GGUF Q4_K_M | weights SHA-256 `b3653029…` | [Apache-2.0](https://huggingface.co/typhoon-ai/typhoon2.5-qwen3-4b-gguf) |
| llama.cpp | b13141 | [MIT](https://github.com/ggml-org/llama.cpp/blob/b13141/LICENSE) |
| Lima | v2.3.1 | [Apache-2.0](https://github.com/lima-vm/lima/blob/v2.3.1/LICENSE) |
| Docker Engine และ Compose CLI ใน Alpine | แพ็กเกจ Alpine 3.24 | [Engine Apache-2.0](https://pkgs.alpinelinux.org/package/v3.24/community/aarch64/docker) และ [Compose Apache-2.0](https://pkgs.alpinelinux.org/package/v3.24/community/aarch64/docker-cli-compose) |

Compose นี้ใช้บริการ LibreChat และ FerretDB เท่านั้น พอร์ตแชตเปิดเฉพาะ loopback ส่วนฐานข้อมูลไม่มีพอร์ตที่เปิดให้เครื่องอื่นใช้ LibreChat ใช้ API ของ llama.cpp ภายในเครื่อง ชุดทดสอบใช้แค็ตตาล็อกของ KU-PAS เฉพาะฝั่งที่เรียกเว็บหลัก ไลเซนส์ Apache-2.0 ในตารางเป็นของไฟล์น้ำหนัก Typhoon รุ่นที่ใช้ทดลอง

## รันเดโม

รันคำสั่งจากโฟลเดอร์นี้ด้วย Python 3.12 และรุ่น llama.cpp ข้างต้นสำหรับ macOS ARM64
ติดตั้ง Lima v2.3.1 จาก [release ทางการ](https://github.com/lima-vm/lima/releases/tag/v2.3.1)
ให้เรียก `limactl` จาก PATH ได้ และแตกชุด macOS ARM64 จาก
[llama.cpp b13141](https://github.com/ggml-org/llama.cpp/releases/tag/b13141)
ให้เรียก `llama-server` ได้ที่ `runtime/llama-b13141/llama-server`

สคริปต์สร้างคีย์เดโมไว้ใน `.env.demo` ส่วนไฟล์โมเดล อิมเมจ VM บัญชีทดสอบ และผลรันอยู่ในโฟลเดอร์ที่ Git ข้าม

```sh
python3 setup-secrets.py
python3 download-model.py
python3 start-model.py
```

แยกหน้าต่างสำหรับ Linux VM สคริปต์จะตรวจไฟล์ Alpine image, เริ่ม VM, ติดตั้ง Compose ภายใน VM และคัดลอกเฉพาะการตั้งค่าของเดโมไปในเครื่องนั้น ค่า `192.168.5.2` ใน `librechat.yaml` คือ host gateway ของเครือข่ายเริ่มต้นของ Lima

```sh
python3 download-model.py alpine
sh start-librechat.sh
```

เข้า [LibreChat เดโม](http://localhost:3180) แล้วสมัครด้วยอีเมลและรหัสผ่านสำหรับทดสอบในเครื่อง จากนั้นเลือก Typhoon 2.5 4B (local)

เมื่อเครือข่ายตัดระหว่างดึงอิมเมจ ใช้สคริปต์ด้านล่างเพื่อดาวน์โหลดต่อทีละช่วง สคริปต์ตรวจ digest ของ manifest และทุกเลเยอร์ก่อนเขียนรายการอิมเมจให้ตัวเริ่มระบบนำเข้า

```sh
python3 download-images.py librechat
python3 download-images.py store
sh start-librechat.sh
```

## วิธีวัด

`compare.py` มีคำถามตัวอย่าง 6 ข้อ แต่ละข้อเริ่มบทสนทนาใหม่ `python3 compare.py kupas` อ่านคำตอบและการ์ดรายวิชาจาก API เว็บจริง ส่วน `python3 compare.py librechat` ส่งชุดเดียวกันผ่าน LibreChat ที่พอร์ต 3180 และใช้บัญชีทดสอบในเครื่อง ฝั่งโมเดลในเครื่องเรียก runtime ตรงได้ด้วย `python3 compare.py typhoon` คำสั่งสุดท้ายใช้วินิจฉัยตัวโมเดลแยกจากผลที่ทดสอบผ่าน LibreChat

ตรวจว่าทักทายได้ตรงเจตนา เข้าใจเงื่อนไขภาษาอังกฤษ อ้างรหัสและหมวดวิชาจากหลักฐาน และขอข้อมูลเพิ่มเมื่อโจทย์ต้องใช้หลักสูตรหรือผลการเรียน คะแนนชุดเล็กนี้ใช้แสดงพฤติกรรมของสองระบบกับคำถามเดียวกัน
