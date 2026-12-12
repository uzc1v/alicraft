# ALICRAFT — 3D Voxel Survival

ALICRAFT — Minecraft Java Edition boshqaruvi, inventari va survival mexanikalariga
yaqin, o‘zining ALICRAFT nomi va dizayniga ega professional 3D voxel survival o‘yini.
Mavjud **Blok Omon Qolish** loyihasining Three.js arxitekturasi saqlangan holda,
bosqichma-bosqich va professional darajada takomillashtirildi.

> Ushbu nashr **to‘liq ishlaydi**: real brauzerda (Three.js + WebGL) sinovdan o‘tkazilgan,
> konsol xatolari yo‘q (faqat zararsiz Tailwind-CDN ogohlantiruishi va kutilgan
> pointer-lock gesture xatosi). Dunyo, inventar, boshqaruv va survival mexanikalari
> haqiqiy ishlaydi.

---

## 1. Fayl tuzilishi

```
ALICRAFT/
├── index.html         # Markup, skriptlar tartibi, Three.js/Tailwind CDN
├── css/
│   └── style.css      # ALICRAFT brendi, animatsiyalar, mobil, inventar UI
└── js/
    ├── data.js        # Namespace, sozlamalar, bloklar/buyumlar, tekstura atlasi,
    │                  #   audio-sintezator, retseptlar, noise utilitalari
    ├── engine.js      # AC.World (chunk meshing, prosedural dunyo, DDA raycast),
    │                  #   AC.Player (sprint/sneak/edge-sneak/bob/fall-damage),
    │                  #   AC.MobSystem (passiv + tungi dushman AI)
    └── game.js        # AC.Inventory + AC.Game: boshqaruv, HUD, inventar UI,
                       #   yasash, pauza/sozlamalar, yuklash, o‘lim, mobil, render loop
```

**Ishga tushirish:** `index.html` ni brauzerda oching (internet kerak — Three.js va
Tailwind CDN’dan yuklanadi). localStorage’ga sozlamalar va o‘yin saqlanadi.

---

## 2. Boshqaruv (Minecraft Java Edition uslubi)

| Tugma | Vazifasi |
|---|---|
| W / A / S / D | Oldinga / chap / orqaga / o‘ng |
| Space | Sakrash |
| Shift | Yugurish (Sprint) — tezlik + bob |
| Ctrl | Cho‘kkalash (Sneak) — bo‘y/kamera pasayadi, sekinlash, edge-sneak |
| Sichqoncha | Kamerani boshqarish |
| Chap tugma (ushlab) | Blok qazish / daraxt kesish / hujum |
| O‘ng tugma | Blok joylashtirish / ovqat yeyish |
| 1 – 9 | Hotbar slotlari |
| G‘ildirak (Mouse Wheel) | Slotlarni almashtirish |
| E | Inventarni ochish/yopish (o‘yin to‘xtaydi) |
| Esc | Pauza menyusi |
| Q | Qo‘ldagi buyumni tashlash (drop) |
| F | Asosiy qo‘l ↔ ikkinchi qo‘l (offhand) almashtirish |
| R | O‘lim ekranidan qayta tug‘ilish |

**Mobil:** virtual joystick, Jump, Sprint, Sneak, Mine (ushlab), Place, Inventory
tugmalari + o‘ng yarim ekrandan qarash boshqaruvi.

---

## 3. Bajarilgan funksiyalar (talablar bo‘yicha)

### ✅ Boshqaruv (§2)
- Sprint (Shift): harakat tezligi oshadi, kamera bob-i kuchayadi, quvvat sarfi balanslangan.
- Sneak (Ctrl): bo‘y va kamera balandligi pasayadi, tezlik sekinlashadi, qo‘l pastga
  tushadi, **edge-sneak** (cho‘kkalab yurganda chetdan tushib ketishning oldini oladi).
  Ctrl qo‘yilsa normal holatga qaytadi — haqiqiy gameplay mexanikasi.
- Q (drop), F (offhand), E (inventar), Esc (pauza), 1-9 + g‘ildirak — barchasi ishlaydi.

### ✅ O‘yinchi (§3)
- Birinchi shaxs kamera, voxel qo‘l modeli.
- Qo‘ldagi asboblar (ketmon/bolta/kurak/qilich) — daraja ranglari bilan.
- Mining swing animatsiyasi, head-bobbing (yurish/sprint), crouch dip, jump/land.
- Hujum vaqtida qo‘l animatsiyasi.

### ✅ Inventar — E (§4)
- 27 asosiy + 9 hotbar + 4 zirh + 1 offhand slot.
- Sichqoncha bilan ko‘chirish: chap = ko‘chirish/birlashtirish/almashtirish,
  o‘ng = bo‘lib olish / bittadan qo‘yish.
- Buyumlar soni, mustahkamlik (tool/armor) indikatori.
- Yasash panjarasi (3×3 + natija sloti, shaklsiz retsept hal qiluvchi) + 31 retseptlik
  retseptlar kitobi (bir bosishda yasash).
- Inventar ochilganda o‘yin vaqtincha to‘xtaydi.

### ✅ Dunyo generatsiyasi (§5)
- Chunkli yuklash/yuklashni o‘chirish (16×16, render distance bo‘yicha streaming —
  cheksizga yaqin).
- Tog‘lar, o‘rmonlar, tekisliklar, qumli cho‘l, qorli hududlar, daryolar/ko‘llar (dengiz
  sathi), g‘orlar (3D noise), yer osti rudalari (chuqurlikka bog‘liq), turli daraxtlar
  (oak + qayin).
- FPS’ni tushirmaydi: chunk bitta merged geometriyaga, frustum culling, DDA raycast.

### ✅ Bloklar va resurslar (§6)
- Grass, Dirt, Stone, Cobblestone, Sand, Sandstone, Gravel, Oak/Birch Log & Planks &
  Leaves, Glass, Coal/Iron/Gold/Diamond Ore, Bedrock, Water, Crafting Table, Furnace,
  Chest, Brick, Snow, Torch.
- Har birining o‘z teksturasi (atlas), qattiqligi, kerakli asbob darajasi va drop mexanikasi.

### ✅ Yasash va asboblar (§7)
- Crafting Table, Furnace, Chest, Torch bloklari.
- Pickaxe / Axe / Shovel / Sword — Yog‘och → Tosh → Temir → Olmos darajalari
  (tezlik, zarar, mustahkamlik).
- Asbob o‘z vazifasiga mos: pickaxe=tosh/ruda, axe=daraxt/taxta, shovel=tuproq/qum/shag‘al.
  Noto‘g‘ri asbob yoki past daraja → drop yo‘q.

### ✅ Survival (§8)
- Health (20 = 10 yurak), Hunger (20 = 10 taom), Armor (himoya kamaytirish),
  Fall damage, kun/tun sikli (120s, Quyosh osmonda harakatlanadi), ovqat yeyish,
  gulxan/mash’ala yaqinida tiklanish, o‘lim ekran, respawn (keepInventory).

### ✅ Moblar (§9)
- Passiv hayvonlar (sigir/qo‘y/cho‘chqa/tovuq) — aylanadi, urganda qochadi, ovqat tushiradi.
- Tungi dushman (zombi) — tunda paydo bo‘ladi, o‘yinchini ta’qib qiladi, hujum qiladi,
  kunduzi olovda kuyadi. Oddiy AI + yer bilan to‘qnashuv.

### ✅ ALICRAFT dizayni (§10)
- Original ALICRAFT logotipi (CSS gradient + voxel soya + float animatsiya).
- Animatsiyali yuklash ekrani (aylanuvchi kub + progress bar).
- Start menyusi (Yangi o‘yin / Davom ettirish), Pauza menyusi, Sozlamalar paneli.
- Pixel/voxel uslubidagi UI, responsive.

### ✅ Grafika va optimizatsiya (§11)
- Three.js davom ettiriladi. Shadow quality (off/low/med/high), render distance (2-10),
  graphics preset (low/med/high → fog/pixelRatio/shadows), frustum culling, texture atlas,
  efficient chunk meshing (face culling), DDA raycast, FPS ko‘rsatkichi.

### ✅ Mobil boshqaruv (§12)
- Virtual joystick + Jump/Sprint/Sneak/Mine/Place/Inventory tugmalari, touch-look.

### ✅ Texnik (§13)
- HTML5 / CSS3 / JS / Three.js r128. Toza, modulli, tartibli kod. Brauzerda xatosiz ishlaydi.

### Qo‘shimcha
- **Saqlash:** sozlamalar va o‘yin (inventar, statistika, pozitsiya, seed) localStorage’da.
- **Tashlangan buyumlar:** Q bilan item-entity tashlanadi, fizika + avto-yig‘ish.
- **Audio:** Web Audio sintezator (chop/mine/dig/break/place/craft/jump/land/hurt/fall/
  step/eat/splash/mob/swing/pickup/drop/ui) — tashqi asset yo‘q.

---

## 4. Qolgan / qisman bajarilgan vazifalar

Bu vazifalar asosiy ishni buzmaydi, keyingi iteratsiyalar uchun:

- **Sprint FOV-kick:** tezlik + bob mavjud, FOV o‘zgarishi hali qo‘shilmagan.
- **Furnace UI:** smelting hozircha retseptlar kitobidagi qisqa yo‘l orqali
  (ruda+ko‘mir → quyma, xom go‘sht → pishgan). Furnace bloki qo‘yiladi/sindiriladi,
  lekin o‘ng tugma bilan alohida pe’ch UI ochildi yo‘q.
- **Chest UI:** sandiq qo‘yiladi/sindiriladi, lekin o‘ng tugma bilan 27-slot ombor UI yo‘q.
- **Shaped crafting:** retseptlar shaklsiz (count-based), 3×3 shakl moslashtirish emas.
- **Armor retseptlari:** faqat temir zirh retseptlari bor (teridan/olmos zirh buyumlari
  aniqlangan, retsepti yo‘q).
- **Non (bread):** bug’doy itemi yo‘qligi sababli retsept yo‘q.
- **Mob animatsiyalari:** voxel box modellar, yaw burilish + oddiy oyog‘ tebrash;
  to‘liq skeletal animatsiya emas.
- **Fon musiqasi:** faqat SFX, ambient musiqa yo‘q.

---

## 5. Sinov

- `node --check` bilan barcha JS fayllar sintaksis tekshirildi (OK).
- Node-based **integration smoke test** (mocked THREE/DOM/localStorage) `AC.Game`
  konstruktorini yaratadi, 170+ loop tick (loading→playing) ishga tushiradi, inventar
  drag/drop, yasash, blok qo‘yish/sindirish, sozlamalar yo‘llarini tekshiradi (OK).
- **Real headless Chromium** (Three.js + WebGL) da: dunyo render bo‘ladi (piksel
  analizida pastki yarim yashil terrain tasdiqlandi), 0 runtime/konsol xatosi, inventar
  to‘liq render (27+9+4+1+9 slot, 31 retsept).

---

## 6. Texnik eslatmalar

- Three.js r128 (original bilan bir xil). Tailwind CDN utility-lar uchun.
- Texture atlas (256×256, 16×16 plitkalar) prosedural chiziladi — tashqi rasm asseti yo‘q.
- Chunk meshing: har chunk uchun 3 bucket (opaque/cutout/translucent) merged geometriya,
  DoubleSide (mustahkamlik uchun), face culling.
- Raycast: Amanatides-Woo DDA (voxel traversali) — barcha meshlarni skanerlamaydi.
- Barcha matn o‘zbek tilida (original loyiha tili saqlangan).
