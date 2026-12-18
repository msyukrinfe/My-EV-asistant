# My EV Assistant — แพตช์ Redis Quota

แพตช์นี้วางทับซอร์ส v1.1 ใน Branch update-v1.1 โดยไม่ลบไฟล์เดิมและไม่แก้ Firebase Security Rules
สร้าง Redis database ใน Upstash Free Tier โดยไม่เพิ่ม payment method หรือ paid add-ons และปิด eviction หากทำได้

1. ตั้ง Environment Variables ใน Vercel Preview ก่อนอัปโหลดโค้ด:
   UPSTASH_REDIS_REST_URL (Config) จาก Upstash REST URL
   UPSTASH_REDIS_REST_TOKEN (Secret) จาก Upstash REST Token ที่มีสิทธิ์อ่านและเขียน ไม่ใช้ Readonly Token
   ห้ามใส่ token จริงใน GitHub หรือส่งในแชท
2. แตก ZIP แล้วลากโฟลเดอร์ server, src, tests และไฟล์ .env.example, UPDATE-QUOTA-TH.md
   ขึ้น GitHub ที่ root ของ Branch update-v1.1 อัปโหลดทับไฟล์เดิมของชื่อเดียวกัน
   รักษาไฟล์เดิมอื่น ๆ ไว้ทั้งหมด ไม่ต้องอัปโหลด ZIP หรือ node_modules
3. Commit changes และรอ Preview Deployment ใหม่ Ready
4. ตรวจ /api/health ว่า quotaStorage: "redis", redisQuotaConfigured: true
   ค่านี้ตรวจว่าตั้งค่าแล้ว ไม่ใช่การยืนยันการเชื่อมต่อจริง
5. ทดสอบส่งข้อความหนึ่งครั้งและทดลองเปิด Live Voice หนึ่ง session
   หาก quota service ไม่สำเร็จ ระบบจะปฏิเสธ AI แทนใช้ counter แบบ server-memory บน Vercel
6. เมื่อทดสอบสำเร็จ ค่อยกำหนดค่าที่จำเป็นใน Production และ merge branch

Redis เก็บ hash ของ owner UID, hash ของ request ID, ตัวนับ, timestamp และ active interaction ID
ไม่เก็บคู่มือรถ ประวัติแชท รูปภาพ เสียง หรือตัว API key
การอ่านคู่มือ Live Voice ใช้ Firebase ID Token ที่ตรวจสอบจากเจ้าของ และอ่านจาก Firestore เดิมตาม Security Rules
Gemini API เป็น AI เพียงบริการเดียวเช่นเดิม ใช้ Free Tier และไม่ควรเปิด Billing
ข้อจำกัด: ยังไม่ได้ทดสอบกับ Redis credentials ของผู้ใช้หรือ Gemini/Firebase จริง
ทดสอบ TypeScript, Build, unit tests 10 กรณี รวม mock REST และ Lua logic ภายในเครื่องผ่าน
โควตาแอปเป็นการป้องกันระดับซอฟต์แวร์ ไม่ใช่การรับประกันค่าใช้จ่ายหรือการหยุด upstream interaction ที่อุปกรณ์ตัดการเชื่อมต่อ
