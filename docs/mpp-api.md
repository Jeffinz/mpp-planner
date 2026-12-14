# MPP API — สรุปที่ตรวจพบ

ระบบ: **Matuphumi Peace Platform (MPP)** — `https://mpp.sbpac.go.th/`
สแตก: Apache + PHP (session cookie ชื่อ `MPP`), frontend Metronic + jQuery
ตรวจเมื่อ 2026-12-03 จากหน้าเว็บจริงด้วยบัญชี role `บัณฑิตอาสา`

ทั้งหมดเป็นข้อสังเกตจากการใช้งานจริง ไม่ใช่เอกสารทางการของ ศอ.บต.

## การยืนยันตัวตน

```
POST /api/login/check_login
Content-Type: application/x-www-form-urlencoded

user=<ชื่อผู้ใช้>&pass=<รหัสผ่าน>
```

ตอบ JSON `{"status":"success"}` และตั้ง cookie `MPP=<session>` — ไม่มี header
`Access-Control-Allow-Origin` ทุก response จึงเรียกจาก origin อื่นด้วย `fetch` ในเบราว์เซอร์ไม่ได้

- ชื่อผู้ใช้ถูกแปลงเป็นตัวพิมพ์เล็กฝั่ง client ก่อนส่ง
- เมื่อ session หมดอายุ endpoint ที่คืน JSON จะตอบ `{"status":"time_out"}`
- `POST /api/login/logout` ออกจากระบบ (พบใน `js_script/home/home.js`)

## รูปแบบ response

| แบบ | ใช้กับ | หมายเหตุ |
| --- | --- | --- |
| HTML fragment | endpoint `*_list`, `ds_vlntr` | เป็นตาราง/การ์ดที่หน้าเว็บยัดลง `#show_data` ตรง ๆ |
| JSON `{status}` | endpoint add/edit/del/updt_st | ค่าที่พบ: `success`, `time_out`, `dup_snd`, `duplc` |
| JSON array | `api_core/*` | ใช้เติม dropdown |

ทุก request ของหน้าเว็บส่ง `X-Requested-With: XMLHttpRequest` และ `Content-Type: application/x-www-form-urlencoded`
(ยกเว้น add/edit ที่ส่ง `multipart/form-data` เพราะมีไฟล์แนบ)

## Endpoint ที่พบ

### Dashboard

```
POST /api/home/ds_vlntr     yr_bg
```

คืน HTML การ์ดสรุป + กราฟ (Highcharts) ของปีงบประมาณที่เลือก

### ภารกิจ — 6 ประเภท

```
POST /api/mission/mission<N>_list     N = 1..6
     yr_bg, topic, province_id, district_id, tambon_id, date_b, date_e, page
POST /api/mission/mission<N>_add      multipart/form-data
POST /api/mission/mission<N>_edit     multipart/form-data
POST /api/mission/mission<N>_del      id
POST /api/mission/mission_updt_st     id, msn_st = Y | N
GET  /iframe/mission/mission<N>_dt?id=<id>
GET  /preview/mission<N>_excel?export=excel&yr_bg=..&topic=..&province_id=..&district_id=..&tambon_id=..&date_b=..&date_e=..
GET  /mission/mission<N>_list         หน้าเว็บ (HTML เต็ม)
GET  /mission/mission<N>_add          หน้าฟอร์ม
GET  /mission/mission<N>_edit?id=<id> หน้าฟอร์มแก้ไข
```

ประเภทที่เห็นในเมนู: 1 การวิเคราะห์เชิงพื้นที่, 2 สื่อสารและสร้างความเข้าใจ,
3 ประสานความร่วมมือ, 4 สนับสนุน ศอ.บต., 5 จิตอาสา, 6 ของดีพื้นที่ จชต.

`mission_updt_st` ใช้ปุ่ม "ผลการดำเนินการ": `Y` = จบภารกิจ, `N` = อยู่ระหว่างดำเนินการ

คอลัมน์ของ list ต่างกันตามประเภท (ตรวจ 2026-12-04): ประเภท 1 มี 8 คอลัมน์ (มีสถานะ),
2 และ 3 มี 7, 4 มีจำนวนผู้เข้าร่วม, 5 มีสถานที่, 6 มี 6 คอลัมน์ — fragment ไม่มี
`<tbody>` และแถวหัวตารางอยู่ใน `<thead>` ปน `<td>Action</td>` ตัว parser จึงจับคู่
คอลัมน์จากชื่อ `<th>` ไม่ใช่ตำแหน่ง

### ฟิลด์ฟอร์มภารกิจประเภท 1

ตรวจจาก `js_script/mission/mission1_add.js` (validator + FormData):

| ฟิลด์ | ชนิด / ข้อกำหนด |
| --- | --- |
| `yr_bg` | ปีงบประมาณ (พ.ศ.) |
| `date_work` | วันที่ปฏิบัติงาน |
| `time_b`, `time_e` | เวลาไป / กลับ |
| `province_id`, `district_id`, `tambon_id` | จังหวัด / อำเภอ / ตำบล |
| `mcode` | รหัสหมู่บ้าน (มาจาก `api_core/get_moo`) |
| `topic` | หัวข้อการวิเคราะห์ |
| `type_cnflct_id` | ประเภทความขัดแย้ง (ต้องมี `cnflct_othr` เมื่อเลือก `TF-000006`) |
| `cnflct_decs` | บรรยายปัญหาที่พบ |
| `type_cnflct_lv_id` | ระดับความรุนแรง |
| `type_cnflct_lv_decs` | บรรยายระดับความรุนแรง |
| `cnflct_axs[]` | ระนาบความขัดแย้ง ≥ 1 ค่า |
| `type_manage_id` | ศักยภาพ/ทางเลือกในการจัดการ |
| `stkhldr[<n>][group_psn_id]`, `[group_psn_lst_id]`, `[group_psn_othr]`, `[pwr_inflnc_id]`, `[type_impct_id]`, `[stkhldr_attd_id]`, `[level_pblc_id]` | ตารางผู้มีส่วนได้ส่วนเสีย `n` เริ่ม 0; ทุกคอลัมน์บังคับ ยกเว้น `group_psn_lst_id` (บังคับเมื่อ option กลุ่มมี `cnt>0`) และ `group_psn_othr` (บังคับเมื่อ `group_psn_lst_id` = `OTHR`); หน้า add/edit มี `level_pblc_decs` (หมายเหตุ ไม่มีเครื่องหมาย `*`; ยังไม่ได้ดู validator) ที่ planner ยังไม่มี; form ของ MPP เปิดมาพร้อม 1 แถวที่ลบไม่ได้ |
| `file_attch` | PDF เท่านั้น ≤ 60 MB |
| `spvr_name`, `spvr_pstn` | ผู้รับรอง + ตำแหน่ง |
| `latitude`, `longitude` | เติมอัตโนมัติจากตำบล เลือกผ่านแผนที่ได้ |

ประเภท 2 เรียก `api_core/get_org_list` และ `api/mission/get_msn1` เพิ่ม;
ประเภท 5 เรียก `api_core/get_org_list`

ประเภท 2, 4, 5 และ 6 มีฟิลด์ `othr_org` (หน่วยงานในพื้นที่) ซึ่ง MPP แสดงและบังคับกรอก
เมื่อเลือกประเภทหน่วยงาน `TO-000002` (หน่วยงานภายนอก) — schema ของ planner เก็บฟิลด์นี้เป็น
optional เพราะบอกเงื่อนไขแบบมีเงื่อนไขไม่ได้ เช่นเดียวกับ `type_org_list_id`

`get_moo` ตอบรายการหมู่บ้านของตำบลโดยเรียงลำดับไม่แน่นอน (เช่น 15, 5, 6, 8, ...) แต่ละแถว
มี `tcode`/`tname` ของตำบลและ `mno` ของหมู่บ้าน planner จึงเรียงตัวเลือกตาม `tcode` แล้ว `mno`

### วันหยุด

```
POST /api/mission/holiday_list    yr, holiday_dt, page
POST /api/mission/holiday_add     multipart: holiday_date, holiday_dt (ไม่มี token)
POST /api/mission/holiday_del     id (ไม่ต้องมี token)
GET  /mission/holiday_edit?id=<id>
```

`holiday_dt` ของ `holiday_list` เป็นตัวกรองรายละเอียด ไม่ใช่วันที่ แต่ของ `holiday_add` คือรายละเอียดที่ต้องกรอก
(`holiday_date` คือวันที่ ปุ่ม datepicker แบบ พ.ศ. `dd/mm/yyyy`) ผลของ add เป็น JSON `success` / `time_out` /
`duplc` หรือสถานะอื่น และ **ไม่คืน id** relay จึงอ่านรายการของ ค.ศ. นั้นหลังเพิ่มแล้วหาแถวที่วันที่ตรงกัน
ถ้าไม่พบหรือพบสองแถว (มีคนเพิ่มด้วยมือ) ตอบ `needs_check` ไม่เดา id

Relay: `GET /holidays?yr=2026` (ค.ศ. 4 หลัก) ตอบ `{rows}`; `POST /holidays` `{date: "YYYY-MM-DD", detail?}` ตอบ
`{status: "success", id}` หรือ `{status: "needs_check", message}`; `POST /holidays/delete` `{id}`

### การพัฒนาตนเอง

```
POST /api/devlp/devslf_list    dev_type_id, dev_name, yr_bg, page
POST /api/devlp/devslf_add     multipart/form-data (ไม่ส่ง token; ยังไม่ได้ทดสอบเขียนจริง)
POST /api/devlp/devslf_edit    multipart/form-data (ไม่ส่ง token; มี hidden id)
POST /api/devlp/devslf_del     id
GET  /devlp/devslf_list        หน้าเว็บ (HTML เต็ม)
GET  /devlp/devslf_edit?id=<id> หน้าฟอร์มแก้ไข
```

คอลัมน์: ลำดับ, ปีงบประมาณ, ชื่อหลักสูตร/กิจกรรม, ประเภทการพัฒนา, วันที่, Action
ฟิลด์ฟอร์ม: `yr_bg` (ค.ศ.), `dev_name`, `time_b`/`time_e` (`HH:mm`), `agncy`, `dev_type_id`
(DT-000001 อบรม, 0002 สัมมนา, 0003 ศึกษาดูงาน, 0004 ออนไลน์/e-Learning), `start_date`/`end_date`
(`dd/mm/yyyy` พ.ศ.), `location`, `benefit`, `spvr_name`, `spvr_pstn`, ไฟล์ `file_cert` (PDF) + `file_pic` (รูป)
`yr_bg` เป็น ค.ศ. เหมือน mission (2570 → 2027)

ผลจากการอ่าน JS และหน้าจริง (2026-12-14, fixture ที่ `tests/fixtures/mpp/devslf-*`):
- validator ของ MPP บังคับ**ทุกฟิลด์** รวม `spvr_pstn`; `file_pic` รับ jpeg/jpg/png (MPP จำกัด 30 MB,
  planner จำกัด 10 MB), `file_cert` PDF ไม่เกิน 60 MB; ชื่อ part ไฟล์คือ `file_cert` และ `file_pic` (ไม่ใช่ `pic[]`)
- ผลตอบเป็น `success`/`time_out`/`duplc`/อื่น ๆ และไม่คืน id; list พิมพ์วันที่เดียว ("24 พ.ย. 2569")
- `devslf_edit?id=` ที่ไม่มี id จริง: HTTP 200 ไม่มี `<form>` และข้อความ "ไม่พบข้อมูลที่ต้องการดำเนินการ"
- ยืนยันสดเมื่อ 2026-12-14 (สร้าง-แก้-ลบหลักสูตรทดสอบผ่าน `createMppClient` ตรงกับ MPP): add/edit รับเวลา `HH:mm`
  (หน้า edit คืน `HH:mm:ss`); add พร้อม `file_cert` + `file_pic` สำเร็จ ไฟล์อยู่ที่ `/files/devslf_cert/DS-<เลข>.pdf` และ
  `/files/devslf_pic/DS-<เลข>.png`; edit ที่ไม่ส่งไฟล์ไม่แตะไฟล์เดิม; edit ที่ส่ง `file_cert` ให้หลักสูตรที่มีแต่รูป
  สำเร็จและรูปเดิมคงอยู่ (ต่างจากบั๊กรูปของ mission); หลักสูตร 3 วันแสดง start/end ตามที่ส่ง, แก้ end_date ได้,
  lookup id หลังสร้างหาเจอด้วยชื่อ + วันเริ่มทั้งหลักสูตรวันเดียวและหลายวัน; ลบแล้วหน้า edit ตอบ not_found
- id ของหลักสูตรถูกใช้ซ้ำหลังลบ (สามหลักสูตรทดสอบต่อเนื่องได้ id เดิมและเลขไฟล์ `DS-001284` เดิม)
- ยังไม่ได้ทดสอบ: ผ่าน UI ของ planner (ต้องล็อกอิน Google ของเจ้าของ), ไฟล์ใกล้ขีดจำกัดขนาด

relay (ดูรูปแบบเดียวกับ `/missions` ด้านล่าง; ไม่มี `type`, ฟิลด์ตรวจกับ `DEVELOPMENT_FIELD_SCHEMA`):

```
POST /development                   multipart: entries (JSON), file_cert?, file_pic?  → {status, message?, mppId?, attachments?}
POST /development/edit              multipart: id, entries (JSON), file_cert?, file_pic?
POST /development/delete            {id}
GET  /development/list?yr=&page=    yr = ค.ศ. → {count, rows: [{id, title, dateText, typeText}]}
GET  /development/form?id=          ไม่มี id = ตัวเลือกของหน้า add; มี id = ค่าและไฟล์ของหลักสูตร, ไม่พบ = 404 not_found
```

`/development/edit` ที่ส่งไฟล์ตอบ 409 `attachment_exists` เฉพาะเมื่อไฟล์ชนิดนั้น (cert หรือรูป) มีอยู่แล้วในหลักสูตร;
ชนิดที่ยังไม่มีเพิ่มได้ (MPP รับ ยืนยันสดแล้ว)
หลักสูตรที่ส่งแล้วแต่ไม่มี `mppId` (lookup หลังสร้างหาแถวเดียวไม่เจอ) ผูกกับ MPP ตอน import ด้วยชื่อ + วันเริ่มตรงทุกตัวอักษร

planner เก็บหลักสูตรเป็นงานที่มี `mpp.kind: "development"`; หลักสูตรหลายวันแสดงเป็นแถบบนปฏิทิน
นำเข้าตามปีงบประมาณด้วย `/development/list` + `/development/form` และผูกด้วย `mppId` อย่างเดียว

### ข้อมูลอ้างอิง

```
POST /api/api_core/list_topic     q            → JSON array (autocomplete หัวข้อ)
POST /api/api_core/get_district   id           → [{district_id, district_name_thai}]
POST /api/api_core/get_tambon     id           → [{tambon_id, tambon_name_thai, lat, lng}]
POST /api/api_core/get_moo        id           → หมู่บ้านของตำบล
POST /api/api_core/get_org_list   id           → หน่วยงาน
POST /api/api_core/get_type_psn   ?            → ประเภทบุคลากร
```

## การเขียนภารกิจผ่าน relay Worker

MPP ไม่ส่ง CORS header แอป static จึงเรียก MPP ตรงไม่ได้ การเขียนภารกิจ (รอบ 1) จึงผ่าน
Cloudflare Worker ชื่อ `mpp-relay` ที่ `https://mpp-relay.k-khemkhao.workers.dev`
(source: `cloudflare/mpp-relay/`) ซึ่งถือ session ของ MPP ไว้ฝั่ง server

- เบราว์เซอร์แนบ Firebase ID token เป็น `Authorization: Bearer <token>` ทุก request
  Worker ตรวจลายเซ็นกับ JWKS ของ Google, ตรวจ `aud`/`iss` และเทียบ uid กับ `ALLOWED_UID`
- origin ที่รับ: `https://jeffinz.github.io` และ `http://localhost:4173` เท่านั้น

```
GET  /form/:type                    → ตัวเลือกของ select ในหน้า add ของประเภทนั้น
GET  /reference/:kind?id=<parent>   kind = district | tambon | moo | orgs | psn
                                    → ผลของ api_core/get_district|get_tambon|get_moo|get_org_list|get_type_psn
                                    (psn: id = group_psn_id, ต่อท้ายด้วย OTHR "อื่น ๆ (ระบุ)" ที่ JS ของ MPP เติมเอง)
POST /missions                      multipart: type, entries (JSON), manifest?, pic[]…
                                    → {status, message?, mppId?, attachments?}
POST /missions/edit                 multipart: type, id, entries (JSON), manifest?, pic[]…
                                    → {status, message?, attachments?}
POST /missions/delete               {type, id} → {status, message?}
```

- `/missions/edit` และ `/missions/delete` อ่านหน้า `GET /mission/mission<N>_edit?id=<id>` ก่อนทุกครั้ง
  - หน้า edit ที่ไม่มี `<input name="id">` และมีข้อความ "ไม่พบข้อมูลที่ต้องการดำเนินการ" (MPP ตอบ HTTP 200
    ไม่มี `<form>` แล้ว redirect ไป list ด้วย JS) → ตอบ `{status: "not_found"}` โดยไม่ post อะไรต่อ
  - หน้า login หรือหน้าที่ไม่มี id และไม่มีข้อความนั้น → 502 (ไม่ใช่ `not_found`) เพื่อไม่ให้ session ที่หลุด
    ทำให้ planner ลบงานที่ภารกิจยังอยู่ใน MPP
- edit post ไป `POST /api/mission/mission<N>_edit` เป็น multipart ไม่มี `token` (หน้า edit มี hidden แค่ `id`)
  - allowlist ของ `entries` = ชื่อ control ในหน้า edit (ยกเว้น `id`, `token`, `type="file"`); ชื่ออื่นตอบ 400
    `field <name> is not on the MPP edit form`; ยกเว้นฟิลด์ใน schema กลางที่หน้า edit ไม่มี
    (ประเภท 3 `type_vlntr_id`) ถูกตัดทิ้งเงียบ ๆ เพราะ MPP ไม่มีที่เก็บ
  - Worker เติมทุก control ในหน้า edit ที่ `entries` ไม่มี ด้วยค่าปัจจุบันของหน้า (checkbox/radio เฉพาะที่ checked,
    select ตัวที่ `selected`, textarea ข้อความข้างใน) เพื่อไม่ให้ฟิลด์ที่ planner ไม่รู้จักถูกล้าง;
    ชื่อใน `entries` ชนะเสมอ planner จึงส่ง `""` เพื่อล้างฟิลด์ได้
  - ตาราง stakeholder ของประเภท 1 อยู่ใน `data-repeater-list="stkhldr"`; jquery.repeater ของ MPP เปลี่ยนชื่อ
    control เป็น `stkhldr[<ลำดับเริ่ม 0>][field]` ก่อนส่ง Worker จึงอ่านด้วยชื่อแบบนั้น. ถ้า `entries` มี cell ใดของตาราง
    แถวใน `entries` แทนตารางทั้งหมด (ไม่เติมแถวจากหน้า edit รวม `level_pblc_decs`); ไม่มี cell เลย = เติมแถวเดิมทั้งหมด
- delete post ไป `POST /api/mission/mission<N>_del` แบบ urlencoded `{id}` ไม่มี token
- ไฟล์แนบ (`/missions` และ `/missions/edit`):
  - body เป็น multipart ที่ text part มาก่อน (`type`, `id`, `entries`, `manifest`) แล้วตามด้วย part ไฟล์ที่เบราว์เซอร์
    ตั้งชื่อ `pic[]` ไว้เอง. `manifest` = JSON `[{field: "pic[]", name, type, size}]` หนึ่งตัวต่อไฟล์; ไม่มีไฟล์ = ไม่ส่ง
  - Worker อ่านเฉพาะ text part ข้างหน้า (ไม่เกิน 256 KiB, เกิน = 413) แล้วต่อ part ของตัวเอง (`token`/`id`, entries,
    ฟิลด์ที่เติมจากหน้า edit) ไว้หน้า byte ของไฟล์ที่ไม่แตะเลย แล้วสตรีมไป MPP ด้วย `FixedLengthStream`
    (`cloudflare/mpp-relay/src/multipart.js`) ไม่ buffer ไฟล์. body ไม่มีไฟล์ = post `FormData` ปกติ
  - ตรวจไฟล์จาก `manifest` ตามกติกาใน `js/domain/mpp-files.js` (1 = PDF ไฟล์เดียว ≤ 60MB, 2–5 = รูป ≤ 2 ไฟล์
    ไฟล์ละ ≤ 10MB, 6 = วิดีโอไฟล์เดียว ≤ 60MB; 1MB = 1,048,576 byte; ชนิดตาม `accept` ของ MPP) → ผิด = 400
    ข้อความไทย. ขนาดจริงวัดก่อนส่งต่อไม่ได้ จึงบังคับ `Content-Length` ของส่วนไฟล์ ≤ ผลรวม `size` + 64 KiB
    (เกิน = 413 `upload larger than declared`); body ที่มีไฟล์แต่ไม่มี `Content-Length` = 411;
    part ไฟล์ที่ไม่มีใน manifest หรือ manifest ที่ไม่มีไฟล์ = 400
  - ตรวจจาก body จริงได้แค่ header ของ part ไฟล์แรก (อ่านก่อนส่งต่อ): `Content-Type` ต้องตรง `accept` ของประเภท
    ไม่งั้น 400 `the first file part must be <accept>`. จำนวน part ไฟล์และชนิดของ part ที่ 2 เป็นต้นไปตรวจไม่ได้
    โดยไม่อ่าน byte ไฟล์ก่อน และถ้าตรวจระหว่างสตรีม byte ก่อนหน้าถึง MPP ไปแล้ว (ไม่รู้ว่า MPP ทำอะไรกับ body ที่ถูกตัด).
    **manifest จึงเป็นแค่คำแจ้งของ client** สำหรับจำนวน/ชนิดที่เหลือ: ยอมได้เพราะ relay รับเฉพาะ token ของเจ้าของ
    (`ALLOWED_UID`) และ planner ตรวจกติกาเดียวกันก่อนส่ง; Worker จำกัดได้แค่ขนาดรวมผ่าน `Content-Length`
  - edit พร้อมไฟล์รับเฉพาะประเภท 2–5 (`EDIT_FILE_TYPES`); ประเภท 1 และ 6 = 400
    `files can only be added when the mission is created for this type` จนกว่าจะทดสอบสด
  - edit พร้อมไฟล์: Worker หา URL ใต้ `/files/mission<N>/` ในหน้า edit (`#preview-img`; PDF อยู่ในลิงก์
    `/preview/pdf_vw?file=<path ที่ encode>`), ไม่เจอ = อ่านหน้า detail `GET /iframe/mission/mission<N>_dt?id=`.
    เจอไฟล์ = **409 `{error: "attachment_exists", attachments: [<URL>]}` ก่อน post ใด ๆ** (planner เก็บ URL
    เป็น `mpp.attachments` แล้วซ่อนช่องเลือกไฟล์). หน้าที่ไม่มีรูปมี `<img src="/imgs/no-img.png">`
    ใน `#preview-img` เสมอ จึงใช้ "มี img ใน #preview-img" เป็นสัญญาณไม่ได้
  - หลัง `success` ที่ส่งไฟล์และรู้ id: Worker อ่าน URL ไฟล์จากหน้า edit/detail อีกครั้งแล้วตอบ `attachments`
    (dedupe; ตัด `?tm=` ที่ MPP ต่อท้ายทุกครั้งที่แสดงหน้า). อ่านไม่ได้ = ไม่มี `attachments` แต่ยังเป็น `success`
  - planner เก็บ `mpp.attachments` = `[{kind, name, url}]` จาก URL ของ MPP เท่านั้น ไม่เก็บไฟล์; คำตอบที่ไม่มี
    `attachments` ไม่แตะค่าที่เก็บไว้
  - create ที่ล้ม (`error`) ขณะแนบไฟล์: ไฟล์ที่เลือกยังอยู่ใน input ของ modal ที่เปิดค้าง (ล้างเมื่อ `sent` หรือเปิด modal
    ใหม่) และ planner เก็บชื่อไฟล์ใน `mpp.unsentFiles`. input ไฟล์เติมกลับไม่ได้ จึงบล็อกการบันทึก create ครั้งต่อไป
    ที่ไม่มีไฟล์ จนกว่าจะเลือกไฟล์ใหม่หรือติ๊ก "ส่งโดยไม่แนบไฟล์"; create ใหม่เขียน `mpp` ทั้งก้อนจึงล้าง `unsentFiles` เอง

- `entries` เป็นคู่ `[name, value]` ตามลำดับ และถูกตรวจกับ schema กลาง (`js/domain/mpp-form.js`)
  ฟิลด์นอก schema ถูกปฏิเสธ
- Worker อ่าน `token` ที่ซ่อนอยู่ในหน้า add **ใหม่ทุกครั้งที่ส่ง** ไม่ใช้ซ้ำ
- ผลตอบกลับใช้ภาษาสถานะของ MPP ตรง ๆ (`success`, `time_out`, `dup_snd`, `duplc`)
  `dup_snd`/`duplc` แปลว่า MPP ได้รับแล้วแต่ต้องไปตรวจในหน้า MPP
- relay เพิ่มสถานะเดียวที่ MPP ไม่มี: `needs_check` พร้อม `message` เมื่อตอบกลับอ่านไม่ได้
  (non-JSON) หรือได้สถานะที่ไม่รู้จัก — แปลว่ายัง**ยืนยันผลไม่ได้** MPP อาจสร้างภารกิจไปแล้ว
  planner จึงเก็บเป็น `needs_check` ไม่ใช่ `error` เพื่อไม่ให้กดบันทึกซ้ำแล้วเกิดภารกิจซ้ำ.
  `error` สงวนไว้ให้ความล้มเหลวที่แน่นอน: network ล่ม, HTTP ไม่ใช่ 2xx, หรือ `time_out`
- ไฟล์แนบ: ฟอร์มส่งชื่อ `pic[]` (input ชื่อ `file_attch` แต่ไม่ถูกส่ง); กติกาต่อประเภท 1 = PDF ไฟล์เดียว,
  2–5 = รูปสูงสุด 2, 6 = วิดีโอไฟล์เดียว. **ห้ามส่ง `pic[]` ตอน edit ถ้ามีไฟล์เดิม** (MPP ทำรูปหายหรือแทนผิด
  ดูตารางใน spec รอบ 2); edit ที่ไม่ส่งไฟล์ไม่แตะไฟล์เดิม; ไม่มี endpoint ลบ/แทนไฟล์ทีละไฟล์
- งานที่ผูก `mppId` แล้ว: แก้ใน planner → `/missions/edit`; ลบใน planner → ยืนยันแล้ว `/missions/delete`
  ก่อนลบใน Firestore. งานที่ส่งแล้วแต่ไม่มี `mppId` (รอบ 1) แก้/ลบเฉพาะใน planner

secrets ของ Worker (ตั้งด้วย `npx wrangler secret put <ชื่อ>` ใน `cloudflare/mpp-relay/`):
`PROJECT_ID`, `ALLOWED_UID`, `MPP_USER`, `MPP_PASS` — ไม่เก็บในไฟล์หรือในแชท

## การแบ่งหน้า

list คืน 20 แถวต่อหน้า และมี label `จำนวน N รายการ` อยู่บน fragment
ตัวเลือกหน้าเป็น `<a class="page" href-val="2">` (หน้าแรกเป็น `class="... active ..."`
และไม่มี class `page`) — ตัวเลขใน `href-val` คือค่า `page` ที่ต้องส่งรอบถัดไป

## ปีงบประมาณ

`yr_bg` ของ mission list ต้องเป็น **ค.ศ.** ไม่ใช่ พ.ศ. ทั้งที่หน้าเว็บแสดง พ.ศ.

- UI แสดง `2570` → ส่ง `yr_bg=2027` (ลิงก์ Excel export ในหน้า list ยืนยันค่านี้)
- ส่ง `2570` ตรง ๆ จะได้ 0 แถว
- ปัจจุบันปีงบประมาณไทยเริ่มตุลาคม

`holiday_list` ใช้ `yr` เป็น ค.ศ. ของวันหยุด; ส่งปีที่ไม่มีข้อมูลจะได้ 0 แถว
ส่งค่าว่างจะได้ทั้งหมด — `scripts/mpp-sync.mjs` จึงไม่ส่ง `yr`

## สคริปต์ที่มีในโปรเจ็ค

`scripts/mpp-sync.mjs` (`npm run mpp:sync`) ล็อกอินด้วย `MPP_USER`/`MPP_PASS`
แล้วดึง mission ทุกประเภท + วันหยุด + การพัฒนาตนเองของปีงบประมาณ เขียน JSON ก้อนเดียวที่
`backups/mpp/<timestamp>.json` เท่านั้น planner ไม่อ่านไฟล์นี้อีก
(การนำเข้าเข้า planner ทำผ่านแผงซิงค์ในแอป โดยเรียก Worker `mpp-relay`):

```json
{
  "generatedAt": "...",
  "baseUrl": "https://mpp.sbpac.go.th",
  "year": 2570,
  "apiYear": 2027,
  "holidays": [{ "seq": 1, "holidayDate": "27/12/2569", "detail": "วันหยุด", "id": "..." }],
  "development": [{ "seq": 1, "year": 2570, "title": "ชื่อหลักสูตร", "category": "อบรม",
                    "date": "24 พ.ย. 2569", "id": "..." }],
  "missions": {
    "mission1": [{ "seq": 1, "year": 2570, "workDate": "5 พ.ย. 2569", "topic": "...",
                   "conflictType": "...", "supervisorName": "...", "supervisorPosition": "...",
                   "recordedBy": "...", "recordedAt": "...", "status": "...", "id": "..." }]
  }
}
```

สคริปต์เรียกเฉพาะ endpoint อ่าน (`*_list`) ไม่เรียก add/edit/del/updt_st

ไฟล์ผลลัพธ์มีชื่อบุคคลจริง จึงถูก gitignore และไม่ควรแชร์หรือ deploy ขึ้นโฮสต์สาธารณะ

## หมายเหตุและข้อจำกัด

- ไม่มี public API, ไม่มี OpenAPI/Swagger — ทุก path ที่ไม่รู้จักคืนหน้า login ด้วย HTTP 200
- `id` ใน URL เป็น token ไม่โปร่งใส (base64 13 ไบต์สำหรับภารกิจ, 12 ไบต์สำหรับวันหยุด)
  ถอดด้วย XOR ง่าย ๆ ไม่ได้ — ต้องใช้ค่าที่ API คืนมาเท่านั้น
- endpoint list เป็น POST ที่คืน HTML ไม่ใช่ REST/JSON จึงต้อง parse HTML
  (ตัว parse อยู่ใน `scripts/lib/mpp-parse.mjs`)
- ยังไม่ได้ตรวจ: `/vlntr/vlntr_agrmnt`, `/news/news_list`,
  `/download/list_doc`, `/user/profile` และรูปแบบไฟล์จาก `/preview/*_excel`
- ตัวเลขบน dashboard (เช่น "ภารกิจทั้งหมด 63 รายการ") ยังไม่ยืนยันว่าเป็นยอดของบัญชี
  หรือยอดระดับศูนย์
- การอ่านของ `scripts/mpp-sync.mjs` เป็น read-only: ไม่เรียก endpoint ที่เขียนข้อมูล
