# Real-drone reference dossiers

Specifications for building simulation models of real FPV drones,
researched 2026-06-11 (one per class, distinct manufacturers; a bonus
5" alternate). Compiled from manufacturer pages, manuals, shop spec
sheets, and bench thrust databases — gaps are marked NOT FOUND rather
than guessed. Use with the planned thrust-bench calibration feature:
the dyno tables map (throttle, thrust, current) directly onto
max_thrust / resistance_ohm / idle_current_a fits.

All findings gathered. Here is the complete report.

# GEPRC CineLog35 V2 — Physical Specification Dossier (for simulation modeling)

**Variant note:** The CineLog35 V2 (2023) ships in three variants on the same frame/FC/motors: **Analog** (Caddx Ratel 2 + GEPRC RAD VTX), **HD O3** (DJI O3 Air Unit), and **HD Walksnail** (Avatar V2 + Micro Cam V2). All are 6S. Each is offered PNP / ELRS 2.4G / TBS Nano RX, with optional GEP-M10 GPS.

**Important motor caveat:** GEPRC's changelog on the product page states: *"May 8, 2023: CineLog35 V2 motor changed from SPEEDX2 2105.5-2150KV(6S) to SPEEDX2 2105.5-2650KV(6S)."* Oscar Liang's review unit (early 2023) had the 2150KV motors; current spec is 2650KV. Some retailer listings (e.g. RDQ Walksnail variant) still show 2150KV.

## 1. Summary spec table

| Item | Value | Source |
|---|---|---|
| Wheelbase | 142 mm | geprc.com product pages |
| Dry weight, Analog (TBS Nano RX) | 263.8 g (no battery) | geprc.com analog page |
| Dry weight, HD O3 (TBS Nano RX) | 285.8 g (no battery) | geprc.com HD O3 page, RDQ |
| Dry weight, Walksnail variant | NOT FOUND (not stated on RDQ/GetFPV) | — |
| Measured (Oscar, O3+GPS) | 309 g w/o battery, w/o GoPro; 365–366 g with Naked GoPro + adapter | oscarliang.com |
| AUW (derived) | ~494–512 g (285.8 g + 6S 1300 pack 208–226 g), + GoPro if fitted | derived |
| Frame | GEP-CL35 V2, 133.7 g; duct/prop-guard internal Ø 95 mm; top 2 mm / bottom 1.5 mm / arm 3.5 mm; FC mount 25.5×25.5; motor mount 12×12 | geprc.com frame page |
| Overall L×W×H | V2: NOT FOUND officially. V1 CL35 frame reference: 203×203×42 mm incl. prop guards (V2 footprint geometrically consistent: 142 mm wheelbase + ~100 mm OD ducts) | GetFPV/FPV24 V1 frame listings |
| Motors | GEPRC SPEEDX2 2105.5-2650KV (6S) ×4 (pre-May 2023: 2150KV) | geprc.com |
| Props | HQProp DT90MMX3 ("Duct-T90"), 90 mm (3.5"), pitch 3", 3-blade, 2.35 g, PC | geprc.com / hqprop.com |
| FC/ESC | GEP-F722-45A AIO V2 (STM32F722RET6, ICM-42688-P, AT7456E OSD), 8-bit 45A 4-in-1 ESC | geprc.com |
| Betaflight | Target `GEPRC_F722_AIO` (STM32F7X2), BF 4.4.2, DSHOT300 bidir, motor_poles 14 | GEPRC CLI dump |
| Battery | 6S LiPo 1050–1300 mAh, XT60 (XT60E1-M recessed port). Tattu R-Line 6S 1300: 95C=226 g, V3 120C=208 g, V6 160C=203 g | geprc.com / genstattu.com |
| Flight time | 5:00–8:30 claimed; ~6 min with GoPro Hero 11 + 6S 1300 measured | geprc.com / oscarliang.com |
| Camera (Analog) | Caddx Ratel 2: 1/1.8" Starlight CMOS, 2.1 mm lens, FOV 165° (mfr does not specify axis; community treats as diagonal), 1200TVL, 5.9 g, 19×19×20 mm | caddxfpv.com / GetFPV |
| Camera/VTX (O3) | DJI O3 Air Unit: 1/1.7" sensor, FOV 155° (super-wide, diagonal), f/2.8, 2.34 mm focal, 36.4 g incl. camera | dji.com specs |
| Camera/VTX (Walksnail) | Avatar HD Micro Cam V2 (gyro, Gyroflow) + Avatar V2 VTX (32 GB) | RDQ |
| VTX (Analog) | GEPRC RAD 1W (UFL) 5.8G; RAD MINI 1W = 4.7 g net (8.4 g with metal shell); antenna GEPRC Peano 5.8 RHCP UFL | geprc.com analog page / RAD MINI page |
| RX | GEPRC ELRS Nano 2.4G 0.6 g (PA100 0.7 g, DUAL diversity 1.1 g); TBS Nano RX option | geprc.com RX pages |
| GPS (option) | GEP-M10 | geprc.com |

## 2. Motor — GEPRC SPEEDX2 2105.5 (full data)

From GEPRC product page + official spec sheet (image on mepsking mirror of GEPRC marketing material):

- Stator: 21 mm × 5.5 mm; configuration **12N14P**; N52H arc magnets
- KV options: 2450 / 2650 / 3450 (CineLog35 V2 uses **2650KV** on 6S)
- Weight: **21.0 g** (with 3 cm wire); full leads 22AWG × 150 mm
- Dimensions: Ø25.65 × 15.7 mm; shaft Ø1.5 mm (prop), Ø3.0 mm bell shaft; mount 12×12 mm M2, 5 mm hole circle on prop side
- **Internal resistance: 2650KV = 65 mΩ; 3450KV = 48 mΩ** (official spec sheet)
- Idle current: 2650KV = 1.3 A; 3450KV = 1.8 A
- Max power/current: 2650KV = 559 W / 34.9 A; 2450KV = 507 W / 31.7 A; 3450KV = 558 W / 34.9 A
- Rated voltage: 2650KV = 2–6S; 3450KV = 3–4S

## 3. Official thrust tables (transcribed verbatim from GEPRC "MOTOR DATA TABLE" image)

Per-motor static thrust. 12 V ≈ 3S, 16 V ≈ 4S, 24 V ≈ 6S. (No 2650KV + 90 mm-prop row exists; closest 6S datapoints are the ducted Gemfan D76 props, closest 90 mm-prop datapoints are on the 3450KV.)

**SPEEDX2 2105.5 2650KV**

| Propeller | V | Throttle | Current (A) | Thrust (g) | Power (W) | Eff (g/W) | Temp |
|---|---|---|---|---|---|---|---|
| GF D76 | 24 | 50% | 5.7 | 350 | 136.8 | 2.558 | 76°C |
| GF D76 | 24 | 100% | 24.1 | 926 | 578.4 | 1.601 | |
| GF D76×5 | 24 | 50% | 6.9 | 372 | 165.6 | 2.246 | 78°C |
| GF D76×5 | 24 | 100% | 25.9 | 973 | 621.6 | 1.565 | |
| GF4024R | 12 | 50% | 2.4 | 140 | 28.8 | 4.861 | 51°C |
| GF4024R | 12 | 100% | 11.3 | 450 | 135.6 | 3.319 | |
| GF4024R | 16 | 50% | 3.6 | 231 | 57.6 | 4.010 | 56°C |
| GF4024R | 16 | 100% | 17.6 | 725 | 281.6 | 2.575 | |
| HQ T5×3R | 12 | 50% | 4.1 | 258 | 49.2 | 5.244 | 60°C |
| HQ T5×3R | 12 | 100% | 18.8 | 707 | 225.6 | 3.134 | |
| HQ T5×3R | 16 | 50% | 5.9 | 396 | 94.4 | 4.195 | 75°C |
| HQ T5×3R | 16 | 100% | 27.8 | 1059 | 444.8 | 2.381 | |
| GF5125R | 12 | 50% | 3.6 | 231 | 43.2 | 5.347 | 61°C |
| GF5125R | 12 | 100% | 18.8 | 726 | 225.6 | 3.218 | |
| GF5125R | 16 | 50% | 6.5 | 408 | 104.0 | 3.923 | 76°C |
| GF5125R | 16 | 100% | 28.5 | 1113 | 456.0 | 2.441 | |
| GF6026 | 12 | 50% | 5.1 | 333 | 61.2 | 5.441 | 67°C |
| GF6026 | 12 | 100% | 24.1 | 895 | 289.2 | 3.095 | |
| GF6026 | 16 | 50% | 8.1 | 537 | 129.6 | 4.144 | |
| GF6026 | 16 | 100% | 34.9 | 1304 | 558.4 | 2.335 | 84°C (HOT) |

**SPEEDX2 2105.5 3450KV** (includes Gemfan D90×3 — same 90 mm ducted class as the stock HQ DT90)

| Propeller | V | Throttle | Current (A) | Thrust (g) | Power (W) | Eff (g/W) | Temp |
|---|---|---|---|---|---|---|---|
| GF D76×5 | 12 | 50% | 5.3 | 212 | 63.6 | 3.333 | 64°C |
| GF D76×5 | 12 | 100% | 23.5 | 566 | 282.0 | 2.007 | |
| GF D76×5 | 16 | 50% | 9 | 333 | 144.0 | 2.313 | 81°C |
| GF D76×5 | 16 | 100% | 34 | 853 | 544.0 | 1.568 | |
| GF D90×3 | 12 | 50% | 6 | 298 | 72.0 | 4.139 | 66°C |
| GF D90×3 | 12 | 100% | 24.8 | 683 | 297.0 | 2.295 | |
| GF D90×3 | 16 | 50% | 9.6 | 419 | 153.6 | 2.728 | 83°C (HOT) |
| GF D90×3 | 16 | 100% | 34.9 | 1007 | 558.4 | 1.803 | |
| GF4024R | 12 | 50% | 4.6 | 225 | 55.2 | 4.076 | 63°C |
| GF4024R | 12 | 100% | 21.7 | 671 | 260.4 | 2.577 | |
| GF4024R | 16 | 50% | 7.6 | 379 | 121.6 | 3.117 | 81°C |
| GF4024R | 16 | 100% | 33.6 | 1038 | 537.6 | 1.931 | |
| HQ T5×3R | 12 | 50% | 8.5 | 412 | 102.0 | 4.039 | 77°C |
| HQ T5×3R | 12 | 100% | 33.9 | 981 | 406.8 | 2.412 | |

(Table source image: `https://img-meps.mepsking.top/material/1/data-test-of-geprc-speedx2-2105-5-2650kv-3450kv-motor.jpg` — GEPRC marketing asset mirrored on mepsking.shop; same table referenced on geprc.com motor page.)

**For your sim:** the stock combo (2650KV, 6S, HQ DT90 in 95 mm duct) has no exact published row. Best anchors: 2650KV + D76 duct prop @ 24 V → 926 g / 24.1 A max per motor (~3.7 kg total, ~3.7:1 TWR at 500 g AUW, ~96 A burst); the 90 mm prop will load slightly heavier than D76. MiniQuadTestBench has **no** 2105.5 test (NOT FOUND there).

## 4. Betaflight defaults (official GEPRC CLI dump, HD ELRS, BF 4.4.2)

- Board: `board_name GEPRC_F722_AIO`, `manufacturer_id GEPR`; firmware "Betaflight / STM32F7X2 (S7X2) 4.4.2"
- Motors: `motor_poles = 14`, `DSHOT300`, `dshot_bidir = ON`, `dshot_idle_value = 550`, `motor_output_limit = 100`
- PIDs (profile "6S"): Roll P38 I102 D29 FF101; Pitch P59 I160 D46 FF159; Yaw P38 I102 D0 FF101; d_min roll 29 / pitch 46; tpa_rate 60
- Rates (Betaflight rates): rc_rate 5/5/5 (i.e. 0.05... interpreted ×100), srate 62/62/62, expo 0
- Filters: gyro LPF1 250 Hz / LPF2 500 Hz; D-term LPF1 71 Hz / LPF2 142 Hz
- Battery: vbat_max 4.20 V/cell, min 3.30 V/cell, `ibata_scale = 100`
- All 12 variant dumps: `https://geprc.com/downloads/cinelog35-v2/` (e.g. `https://geprc.com/wp-content/uploads/2023/04/Cinelog35_V2-HD-ELRS-4.4.2.txt`)
- User manual on the downloads page: listed as "Under Development" — official manual PDF NOT FOUND.

## 5. Items NOT FOUND

- Official overall L×W×H for the V2 complete quad (only V1 frame 203×203×42 mm published)
- Walksnail variant dry weight
- Per-throttle-step (10–100%) thrust curves — GEPRC only publishes 50%/100% points
- 2650KV + DT90 (stock combo) bench data; MiniQuadTestBench coverage
- Caddx Ratel 2 FOV axis specification (165° stated without axis)

## Sources

- GEPRC CineLog35 V2 HD O3: https://geprc.com/product/geprc-cinelog35-v2-hd-o3-fpv-drone/ (285.8 g, 142 mm, motor changelog, battery, FC)
- GEPRC CineLog35 V2 Analog: https://geprc.com/product/geprc-cinelog35-v2-analog-fpv-drone/ (263.8 g, RAD 1W VTX, Ratel 2)
- GEPRC downloads (CLI dumps): https://geprc.com/downloads/cinelog35-v2/
- GEPRC SPEEDX2 2105.5 motor: https://geprc.com/product/geprc-speedx2-2105-5-2450kv-2650kv-3450kv-motor/
- Motor spec sheet + thrust table images (GEPRC assets, mepsking mirror): https://www.mepsking.shop/geprc-speedx2-21055-motor-for-fpv-drone.html
- GEP-CL35 V2 frame: https://geprc.com/product/gep-cl35-v2-frame/ ; Pyrodrone mirror: https://pyrodrone.com/products/geprc-gep-cl35-v2-3-5-drone-frame-kit
- V1 frame dims reference: https://www.getfpv.com/geprc-cinelog-35-3-5-cl35-cinewhoop-frame-kit.html
- HQProp DT90MMX3: https://geprc.com/product/hqprop-dt90mmx3-3-5-inch-90mm-propeller/ ; https://www.hqprop.com/hqprop-duct-t90mmx3-for-cinewhoop-grey-2cw2ccw-poly-carbonate-p0351.html
- Oscar Liang review: https://oscarliang.com/geprc-cinelog35-v2/
- RDQ O3 listing: https://www.racedayquads.com/products/geprc-bnf-cinelog35-v2-hd-6s-3-5-cinewhoop-w-dji-o3-air-unit-o3-camera-choose-your-version-gps ; Walksnail: https://www.racedayquads.com/products/geprc-bnf-cinelog35-v2-hd-6s-3-5-cinewhoop-w-walksnail-avatar-v2-avatar-micro-cam-v2-elrs-2-4ghz
- DJI O3 Air Unit specs: https://www.dji.com/o3-air-unit/specs
- Caddx Ratel 2: https://www.caddxfpv.com/products/ratel-2-1-1-8inch-starlight-sensor-freestyle-fpv-camera
- GEPRC RAD MINI 1W VTX: https://geprc.com/product/geprc-rad-mini-5-8g-1w-vtx/
- GEPRC ELRS Nano RX: https://geprc.com/product/geprc-elrs-nano-receiver/
- Tattu R-Line 6S 1300 weight: https://genstattu.com/tattu-r-line-1300mah-95c-6s1p-lipo-battery-pack-with-xt60-plug.html


---

All data gathered. Here is the complete research report.

---

# BetaFPV Air65 (primary) & Meteor65 Pro — Physical Specification Research

The **Air65** has the most complete published spec set, including full factory motor thrust tables and an official factory Betaflight CLI dump. Meteor65 Pro key numbers are included at the end.

## 1. Summary spec table — BetaFPV Air65 (current Racing / Freestyle / Champion versions)

| Item | Value | Source |
|---|---|---|
| Dry weight (no battery) | **17.3 g** (Racing & Freestyle), 17.4 g ±0.15 g (Champion); Oscar Liang measured 17.25 g | [betafpv.com Air65](https://betafpv.com/products/air65-brushless-whoop-quadcopter), [Oscar Liang](https://oscarliang.com/betafpv-air65/) |
| Battery weight | LAVA 1S 300 mAh 75C = **8.3 g**; LAVA 1S 260 mAh 80C = **7.11 g** (54×11×6.5 mm) | [betafpv.com LAVA 300mAh](https://betafpv.com/products/lava-1s-300mah-75c-battery-5pcs), [fpv24 LAVA 260](https://www.fpv24.com/en/betafpv/betafpv-lipo-battery-lava-bt20-260mah-1s-80c-5-pieces) |
| AUW (derived) | **25.6 g** w/ 300 mAh; **24.4 g** w/ 260 mAh (derived: 17.3 + battery; not published as a single number) | derived |
| Wheelbase | **65 mm** (motor-to-motor diagonal) | [betafpv.com Air65](https://betafpv.com/products/air65-brushless-whoop-quadcopter) |
| Overall L×W×H | **NOT FOUND** (not published). Derivable: 65 mm diagonal wheelbase + 34.9 mm duct OD → ≈ 81×81 mm footprint; duct height 14.5 mm + canopy | frame page below |
| Frame | Air65 frame, PP plastic, **2.67 g**, duct ID/OD 34.9 mm dia × 14.5 mm tall, FC mount 26×26 mm, motor mount 3-M1.4-6.6 mm, fits 31 mm props | [betafpv.com Air65 frame](https://betafpv.com/products/air65-brushless-whoop-frame) |
| Motors | Racing: **0702SE II 27000KV** (1.47 g); Freestyle: **0702SE II 23000KV** (1.45 g); Champion: **0702 II 30000KV** (1.55 g, ball bearings) | [betafpv.com 0702 II motors](https://betafpv.com/products/0702-ii-brushless-motors) |
| Props | Racing/Champion: **Gemfan 1219S 3-blade**, 31 mm (1.2×1.9 in), **0.18 g/prop**; Freestyle: **HQ Ultralight 31 mm 3-blade** (1.2×1.1×3), **0.16 g/prop** | [Gemfan](https://www.gemfanhobby.com/31mm-1219s-pc-3-blade.html), [HQProp](https://www.hqprop.com/hq-ultralight-whoop-prop-31mmx312x11x3-2cw2ccw-pc-1mm-shaft-p0401.html) |
| FC/ESC | **Air Brushless Flight Controller (5IN1)**: STM32G473CEU6 @168 MHz, ICM42688P gyro, 4-in-1 **5A continuous ESC** (BB51, Bluejay 96 kHz), 16 MB blackbox, **3.6 g** | [betafpv.com Air FC](https://betafpv.com/products/air-brushless-flight-controller) |
| Firmware | Betaflight **4.5.0**, target **BETAFPVG473**; ESC fw `A_X_5_96KHz_V0.19.hex` (Bluejay BB51) | [betafpv.com Air FC](https://betafpv.com/products/air-brushless-flight-controller), [support article](https://support.betafpv.com/hc/en-us/articles/32980449219865-CLI-and-Firmware-for-Air65-Racing) |
| Camera | **C03**: 1/3" CMOS, 1200TVL, 2.1 mm (M7) lens, **FOV 160°** (axis not specified), 4:3, **1.45 g**, 11×15×14 mm, 100 mA@5V | [betafpv.com C03](https://betafpv.com/products/c03-fpv-micro-camera) |
| VTX | Onboard 5.8 GHz, **25/100/200/400 mW + PIT** (integrated in FC, included in 3.6 g) | [betafpv.com Air FC](https://betafpv.com/products/air-brushless-flight-controller) |
| RX | Onboard **Serial ELRS 2.4 GHz** (integrated in FC) | [betafpv.com Air FC](https://betafpv.com/products/air-brushless-flight-controller) |
| Battery rec. | **LAVA 1S 260 mAh 80C / 300 mAh 75C LiHV (3.8 V)**, **BT2.0** connector (9 A cont / 15 A burst) | [betafpv.com Air65](https://betafpv.com/products/air65-brushless-whoop-quadcopter) |
| Flight time | ~4 min (260 mAh, 4.35→3.3 V); TWR: Racing 5.82:1, Freestyle 5.26:1, Champion 6.4:1 | [betafpv.com Air65](https://betafpv.com/products/air65-brushless-whoop-quadcopter) |
| Hover throttle | ~30% (Racing), ~35% (Freestyle) | [Oscar Liang](https://oscarliang.com/betafpv-air65/) |

## 2. Thrust tables (factory "Load Performance" data, read from BetaFPV's official outline-drawing images)

All at **4.0 V (1S)**, per single motor. Source images (from [0702 II product page](https://betafpv.com/products/0702-ii-brushless-motors)):
- 0702SE II chart: `https://cdn.shopify.com/s/files/1/1778/6615/files/0702SE_II_a61328e2-6ca0-48d7-839d-d9772115362c_1024x1024.jpg`
- 0702 II chart: `https://cdn.shopify.com/s/files/1/1778/6615/files/0702_II_27076158-a14d-4ebf-8852-ba8a74337b6f_1024x1024.jpg`

### 0702SE II 23000KV + GF 1219S-3P (Air65 Freestyle-class motor)
| Throttle % | Current (A) | Thrust (g) | Eff (g/W) | Input (W) |
|---|---|---|---|---|
| 10 | 0.15 | 0.55 | 0.92 | 0.60 |
| 20 | 0.57 | 2.70 | 1.18 | 2.28 |
| 30 | 1.01 | 5.48 | 1.36 | 4.04 |
| 40 | 1.42 | 8.93 | 1.57 | 5.68 |
| 50 | 1.83 | 12.30 | 1.68 | 7.32 |
| 60 | 2.30 | 16.08 | 1.75 | 9.20 |
| 70 | 2.67 | 20.56 | 1.93 | 10.68 |
| 80 | 3.12 | 24.50 | 1.96 | 12.48 |
| 90 | 3.49 | 27.50 | 1.97 | 13.96 |
| 100 | 4.19 | 32.00 | 1.91 | 16.76 |

### 0702SE II 27000KV + GF 1219S-3P (Air65 Racing motor)
| Throttle % | Current (A) | Thrust (g) | Eff (g/W) | Input (W) |
|---|---|---|---|---|
| 10 | 0.22 | 0.70 | 0.80 | 0.88 |
| 20 | 0.77 | 2.76 | 0.90 | 3.08 |
| 30 | 1.39 | 5.94 | 1.07 | 5.56 |
| 40 | 1.92 | 9.65 | 1.26 | 7.68 |
| 50 | 2.42 | 13.69 | 1.41 | 9.68 |
| 60 | 2.90 | 18.35 | 1.58 | 11.60 |
| 70 | 3.34 | 22.40 | 1.68 | 13.36 |
| 80 | 3.86 | 26.90 | 1.74 | 15.44 |
| 90 | 4.32 | 30.92 | 1.79 | 17.28 |
| 100 | 5.20 | 35.40 | 1.70 | 20.80 |

### 0702 II 30000KV + GF 1219S-3P (Air65 Champion motor)
| Throttle % | Current (A) | Thrust (g) | Eff (g/W) | Input (W) |
|---|---|---|---|---|
| 10 | 0.22 | 0.71 | 0.81 | 0.88 |
| 20 | 0.76 | 2.91 | 0.96 | 3.04 |
| 30 | 1.37 | 6.50 | 1.19 | 5.48 |
| 40 | 1.90 | 10.00 | 1.32 | 7.60 |
| 50 | 2.47 | 14.36 | 1.45 | 9.88 |
| 60 | 2.87 | 18.75 | 1.63 | 11.48 |
| 70 | 3.30 | 24.00 | 1.82 | 13.20 |
| 80 | 3.80 | 28.60 | 1.88 | 15.20 |
| 90 | 4.23 | 32.40 | 1.91 | 16.92 |
| 100 | 5.15 | 37.20 | 1.81 | 20.60 |

(4-motor max thrust at 4 V: Racing ≈ 141.6 g vs 25.6 g AUW; "remark: test samples only".)

### 0802SE 19500KV (Meteor65 Pro motor) — current-indexed table, 4 V; chart image: `https://cdn.shopifycdn.net/s/files/1/1778/6615/files/e49fc046e9f2147a82b805f55dbfe02b_18b9e8b2-c209-49e7-b909-497e9e58733e_1200x1200.jpg` (from [0802SE page](https://betafpv.com/products/0802se-22000kv-brushless-motors); throttle % column blank in original)

**GF 35mm-3B prop (the Meteor65 Pro combo):**
| Current (A) | Input (W) | Thrust (g) | Eff (g/W) |
|---|---|---|---|
| 0.5 | 2.00 | 4.1 | 2.05 |
| 1.0 | 4.00 | 8.8 | 2.20 |
| 1.5 | 6.00 | 14.0 | 2.33 |
| 2.0 | 8.00 | 18.5 | 2.31 |
| 2.5 | 10.00 | 23.0 | 2.30 |
| 3.0 | 12.00 | 26.3 | 2.19 |
| 3.4 (max) | 13.60 | 30.6 | 2.25 |

Also in same chart — 0802SE 19500KV w/ GF31mm-3B 1219: max 3.1 A / 24.6 g; w/ GF40mm-2B 1610: max 3.7 A / 33.5 g. 0802SE 23000KV w/ GF35mm-3B: max 3.7 A / 32.6 g.

## 3. Details

**Motors (0702 II family)** — stator Φ9 mm (0702 = 7×2 mm stator class), total length 12.75 mm (body 8.55 + shaft 4.2 mm), shaft Φ1 mm (Φ1.5 mm at bell), mount 3×M1.4 EQS on Φ6.6 mm circle, 35 mm 30AWG leads, JST 1.25 3-pin. Weights (with connector): 23000KV 1.45 g, 27000KV 1.47 g, 30000KV 1.55 g. **Magnet poles: 12** — confirmed by factory CLI `set motor_poles = 12` (9N12P is the standard layout but stator-tooth count is not officially documented). **Internal resistance: NOT FOUND** (not published).

**Factory Betaflight CLI (Air65 Racing, official)** — from [support.betafpv.com article](https://support.betafpv.com/hc/en-us/articles/32980449219865-CLI-and-Firmware-for-Air65-Racing), CLI file `https://support.betafpv.com/hc/article_attachments/32980346303385` ("A65 R_0702SE_27000kv_HQ&GF_300mAh_4.5.0"):
- `board_name BETAFPVG473`, DSHOT300, `dshot_bidir = ON`, `motor_poles = 12`, `yaw_motors_reversed = ON`
- `vbat_max_cell_voltage = 440`, `vbat_warning_cell_voltage = 345`, `ibata_offset = -600`
- Filters: gyro LPF1 off, `dyn_notch_count = 1`, q 500, 120–500 Hz (RPM filtering via bidir dshot)
- Profile 0 (GF 1219S): P/I/D pitch 71/101/60, roll 61/87/44, yaw P/I 61/87, d_min roll/pitch 41/56, tpa_rate 60
- Profile 1 (HQ 31 mm): pitch 67/121/51, roll 61/110/41, yaw 61/110, d_min 41/51, tpa_rate 60
- Rates: factory dump leaves rateprofiles at Betaflight 4.5 defaults
- A Freestyle CLI article also exists: [CLI and Firmware for Air65 Freestyle](https://support.betafpv.com/hc/en-us/articles/32979928476953-CLI-and-Firmware-for-Air65-Freestyle); a community PR (#569, Feb 2026) adds the Air65 Racing factory preset to [betaflight/firmware-presets](https://github.com/betaflight/firmware-presets)

**Mass budget (component weights, published):** frame 2.67 g, FC/ESC/VTX/RX board 3.6 g, motors 4×1.47 = 5.88 g (Racing), props 4×0.18 = 0.72 g, camera 1.45 g, motor gaskets 0.10 g — ≈14.4 g + canopy/antenna/screws/pigtail ≈ 2.9 g → 17.3 g total.

**Dimension drawings:** motor outline drawings at the two CDN URLs above (unit: mm). No full-aircraft L×W×H drawing published — **NOT FOUND**.

## 4. Meteor65 Pro (for comparison)

- Dry weight **23.01 g** (no battery) → AUW ≈ **31.3 g** w/ 8.3 g 300 mAh; wheelbase **65 mm** (O4 HD 2025 version: 66 mm, 24.86 g) — [betafpv.com Meteor65 Pro](https://betafpv.com/products/meteor65-pro-brushless-whoop-quadcopter-1s), [Meteor65 Pro O4](https://betafpv.com/products/meteor65-pro-o4-brushless-whoop-quadcopter)
- Motors: **0802SE 19500KV**, 1.83 g each, stator 10.5 mm OD × 13.8 mm long, brass bushings, M1.4/6.6 mm mounts — [betafpv.com 0802SE](https://betafpv.com/products/0802se-22000kv-brushless-motors)
- Props: **Gemfan 35 mm 3-blade (1.0 mm shaft)**; FC: **F4 1S 5A AIO** (BMI270 gyro, BB51/Bluejay 96k ESC); VTX: **M03 25–350 mW**; camera C03; battery BT2.0 300 mAh 1S 75C; flight time ~4.5 min — [betafpv.com Meteor65 Pro](https://betafpv.com/products/meteor65-pro-brushless-whoop-quadcopter-1s)
- Thrust: see 0802SE table above (~30.6 g/motor max @4 V with 35 mm prop)

## NOT FOUND
- Motor internal resistance (any model); overall aircraft L×W×H; explicit stator tooth count (only 12 magnet poles confirmed); RPM column in all load tables (blank in originals); throttle % for the 0802SE table; third-party bench tests (miniquadtestbench has no 0802/0702 1S data).

## Sources
- https://betafpv.com/products/air65-brushless-whoop-quadcopter
- https://betafpv.com/products/air65-brushless-whoop-frame
- https://betafpv.com/products/0702-ii-brushless-motors (+ the two CDN load-chart JPGs listed above)
- https://betafpv.com/products/0702-brushless-motors
- https://betafpv.com/products/0802se-22000kv-brushless-motors (+ CDN load-chart JPG)
- https://betafpv.com/products/air-brushless-flight-controller
- https://betafpv.com/products/c03-fpv-micro-camera
- https://betafpv.com/products/lava-1s-300mah-75c-battery-5pcs ; https://betafpv.com/products/lava-1s-260mah-80c-battery-5pcs ; https://www.fpv24.com/en/betafpv/betafpv-lipo-battery-lava-bt20-260mah-1s-80c-5-pieces
- https://betafpv.com/products/meteor65-pro-brushless-whoop-quadcopter-1s ; https://betafpv.com/products/meteor65-pro-o4-brushless-whoop-quadcopter
- https://support.betafpv.com/hc/en-us/articles/32980449219865-CLI-and-Firmware-for-Air65-Racing (CLI: /hc/article_attachments/32980346303385) ; https://support.betafpv.com/hc/en-us/articles/32979928476953-CLI-and-Firmware-for-Air65-Freestyle
- https://oscarliang.com/betafpv-air65/
- https://www.gemfanhobby.com/31mm-1219s-pc-3-blade.html ; https://www.hqprop.com/hq-ultralight-whoop-prop-31mmx312x11x3-2cw2ccw-pc-1mm-shaft-p0401.html
- https://www.racedayquads.com/products/betafpv-air65-brushless-whoop-w-elrs-2-4ghz
- https://github.com/betaflight/firmware-presets


---

I have everything needed. Compiling the final report.

# 7" Long-Range FPV Sim Model — Spec Research Report

## Decision: iFlight Chimera7 Pro V2 (chosen) over Flywoo "Explorer LR 4 V2"

**Why:** The Flywoo preference could not be honored because **the Flywoo Explorer LR 4 V2 is a 4-inch drone, not a 7-inch** — Flywoo's own marketing describes it as a 7" LR concept *scaled down* to a sub-250 g 4" airframe (168 mm wheelbase, 1404-class motors, 4024 props). Flywoo currently sells **no 7" long-range model** (their old 7" Mr.Croc is discontinued). Its data is therefore inadequate for a physically accurate 7" simulation regardless of quality. The **Chimera7 Pro V2** is a true 7.5" LR quad with unusually complete published data, including a full factory motor dyno table (transcribed verbatim below from iFlight's test-report PNG).

**Runner-up headline numbers (Flywoo Explorer LR 4 V2, 4"):** 168 mm wheelbase, ~163 g dry / ~242 g AUW with 4S 650 mAh LiPo, NIN 1404 V2 2750KV motors, Gemfan 4024 2-blade props, GOKU F411 FC + 13 A BLHeli_S 4-in-1 (16×16), ~28 min cruise on 4S 18650 Li-Ion. (Oscar Liang review; flywoo.net blocked direct fetches with HTTP 403.)

---

## Summary spec table — iFlight Chimera7 Pro V2

| Item | Value | Source |
|---|---|---|
| Class | 7.5" DeadCat long-range quad | shop.iflight.com Pro1947 |
| Wheelbase | 327 mm (±2 mm) | iFlight shop / Pyrodrone |
| Overall dimensions | 270 × 199 × 34 ±2 mm (L×W×H) | iFlight shop Pro2259 |
| Dry weight (analog, BLITZ Whoop 1.6W VTX) | 705 g (shop page); 665 ±5 g per some retailers — variant/VTX dependent | shop Pro1947 / rotorxpress |
| Dry weight (O4 Pro HD) | 725 ±5 g | shop Pro2259 / Pyrodrone |
| AUW (with 6S 8000 mAh Li-Ion) | ≈1621 ±5 g | shop Pro2259 |
| Battery weight (Fullsend 6S 8000 mAh Li-Ion) | 840 ±10 g (shop spec; implied 896 g from AUW math / some retailers) | shop Pro1914 |
| Motors | iFlight XING2 2809 1250KV, 12N14P, 60.7 g w/ wire, 65.46 mΩ interphase | shop Pro1673 + test PNG |
| Props | HQProp 7.5×3.7×3 (3-blade PC, 9.4 g) or HQ 7.5×3×3 | iFlight shop / HQProp |
| FC | BLITZ F722 (Betaflight target `IFLIGHT_BLITZ_F722`) | shop / EmuFlight issue #765 |
| ESC | BLITZ E55 4-in-1, 2–6S, 55 A | shop Pro1947/2259 |
| Camera (analog) | RaceCam R1 Mini 1200TVL, 2.5 mm lens | Pyrodrone/RCDrone |
| Camera (HD) | DJI O4 Air Unit Pro, 1/1.3" sensor, 155° FOV, 1080p/100fps | shop Pro2259 |
| VTX (analog) | BLITZ Whoop 1.6W (16.5 g) or 2.5W (32 g); 25/400/800/1600 mW steps | shop Pro1947 |
| GPS | iFlight M10-chipset module, GPS+SBAS+Galileo+QZSS+GLONASS, dual 100 mm LR antennas | shop / retailers |
| RX | PNP / ELRS 2.4G / ELRS 868-915 / Crossfire Nano options | shop / Pyrodrone |
| Battery (recommended) | 6S LiPo 3300 mAh min; Li-Ion 4000–8000 mAh (21700, XT60) for LR | shop Pro1947/2259 |
| Performance | ~30 min max hover (6S 8000 no load); 140 km/h max; up to 18 km flight distance claimed | shop Pro2259 / search |
| Frame kit | 175 g (no TPU), 6 mm arms, 3 mm bottom / 2 mm top / 3 mm upper / 3 mm camera plates | ProgressiveRC |

## THRUST DATA — XING2 2809 1250KV factory datasheet (verbatim, 6S)

Source image: `https://shop.iflight.com/image/catalog/TEST REPORT/XING2-2809-1250KV.png` (transcribed from screenshot; motor dimension drawing is in the same PNG: φ35.33 mm bell, 21.7 ±0.2 mm body, 19×19 M3 mount).

**Prop HQ 8×4×3** (motor temp 77 °C):

| Throttle | Voltage (V) | Current (A) | Pull (g) | Power (W) | Eff. (g/W) |
|---|---|---|---|---|---|
| 50% | 23.88 | 9.26 | 994 | 221.1 | 4.50 |
| 60% | 23.78 | 15.62 | 1409 | 371.4 | 3.79 |
| 70% | 23.71 | 21.45 | 1726 | 508.6 | 3.39 |
| 80% | 23.58 | 29.85 | 2158 | 703.9 | 3.07 |
| 90% | 23.44 | 39.27 | 2564 | 920.5 | 2.79 |
| 100% | 23.30 | 49.23 | 2933 | 1147.1 | 2.56 |

**Prop Gemfan GF 7040** (motor temp 69 °C) — closest published match to the stock 7.5" prop:

| Throttle | Voltage (V) | Current (A) | Pull (g) | Power (W) | Eff. (g/W) |
|---|---|---|---|---|---|
| 50% | 23.94 | 5.00 | 579 | 119.7 | 4.83 |
| 60% | 23.89 | 7.77 | 794 | 185.63 | 4.28 |
| 70% | 23.84 | 11.78 | 1094 | 280.84 | 3.90 |
| 80% | 23.76 | 17.10 | 1432 | 406.3 | 3.52 |
| 90% | 23.67 | 23.22 | 1722 | 549.62 | 3.13 |
| 100% | 23.59 | 30.36 | 2092 | 715.28 | 2.92 |

Stock HQ 7.5×3.7×3 sits between these two curves (~2300–2500 g/motor static at 100% is a reasonable interpolation; **no factory table for the exact 7.5×3.7×3 prop was published — NOT FOUND**, and miniquadtestbench has no 2809 entry I could confirm). For 4S: **NOT FOUND** (iFlight tests at 24 V only; the drone is sold as 6S).

## Detail notes

- **Motor electricals (for sim):** 1250KV, 12N14P (14 magnet poles), interphase resistance 65.46 mΩ, peak 50 A / 1145 W @ 24 V, 5 mm Ti shaft, NSK 11×5×5 bearings, N52H curved magnets, 60.7 g incl. 260 mm 18AWG leads.
- **Battery:** Fullsend 6S2P Li-Ion 8000 mAh, EVE INR21700-40PL cells, 22.2 V nominal, 177.6 Wh, 42×64×147 mm, 840 ±10 g, XT60H-F; shop lists "17.5C" discharge which is implausible for 2P 21700 (realistic max ≈70 A continuous from 2×35 A cells) — treat the C figure as suspect.
- **Hover point for sim sanity-check:** AUW 1621 g ÷ 4 motors ≈ 405 g/motor ≈ ~45% throttle on the GF7040 curve, ~5 A/motor — consistent with the claimed ~30 min on 8 Ah.
- **Factory CLI dump / PIDs:** iFlight publishes factory Betaflight dumps + wiring diagrams in a public Google Drive (folder `1r3MNTBNYSzGeRXQg45j4IJVoW1Xjk7Y0`, linked from their Freshdesk article); per-model dump must be located inside the Drive — exact PID values NOT FOUND in fetched pages.
- **NOT FOUND:** frame dimension drawing (only LxWxH numbers published); 4S thrust data; exact 7.5×3.7×3 thrust table; analog camera sensor size/FOV beyond "1200TVL, 2.5 mm"; per-component GPS/RX weights; ESC burst rating.

## Sources

- https://shop.iflight.com/Chimera7-Pro-V2-6S-Pro1947 (analog BNF specs)
- https://shop.iflight.com/Chimera7-Pro-V2-6S-O4-HD-Pro2259 (O4 HD specs, AUW)
- https://shop.iflight.com/XING2-2809-FPV-Motor-Unibell-Pro1673 (motor specs)
- https://shop.iflight.com/image/catalog/TEST%20REPORT/XING2-2809-1250KV.png (thrust datasheet + dimension drawing)
- https://shop.iflight.com/quad-parts-cat20/Fullsend-6S-8000mAh-Li-Ion-Battery-Pro1914 (battery)
- https://pyrodrone.com/products/iflight-chimera-7-pro-v2-o4-6s-hd-long-range-bnf-w-dji-o4-air-unit-pro-choose-receiver
- https://pyrodrone.com/products/iflight-chimera7-pro-v2-analog-5-8g-1-6w-vtx-6s-long-range-bnf-choose-receiver (analog camera/VTX)
- https://www.progressiverc.com/products/iflight-chimera-pro-v2-quad-frame (frame kit)
- https://www.hqprop.com/https-hqprop-75x37x3-light-grey-2cw2ccw-poly-carbonate-p0353.html (prop, 9.4 g)
- https://iflightrc.freshdesk.com/support/solutions/articles/48001148115-firmware-wiring-factory-dumps (factory CLI dumps)
- https://github.com/emuflight/EmuFlight/issues/765 (BLITZ F722 target)
- https://oscarliang.com/flywoo-explorer-lr/ (Flywoo Explorer LR is 4", runner-up numbers)
- https://flywoo.net/collections/explorer-lr (Flywoo lineup — 4" only; flywoo.net returned 403 to direct fetches)
- https://rcdrone.top/products/iflight-chimera7-pro-analog-v2-fpv and https://www.rotorxpress.com/product/iflight-chimera7-pro-analog-v2-6s-fpv-long-range-bnf-with-racecam-r1-mini-1200tvl-2-5mm-cam-xing2-2809-1250kv-motor-for-fpv-without-receiver/ (RaceCam R1 Mini, 665 g figure)


---

All four combos are now covered with primary or proxy data. Closing out with the final report.

# Bench thrust test data — findings

## 1) BetaFPV 0802SE 19500KV on 31mm prop @ 1S

### A. Manufacturer datasheet (BetaFPV official, on product page)
Source page: https://betafpv.com/products/0802se-22000kv-brushless-motors (page sells 19500KV/23000KV; the "Load Performance" datasheet is this image embedded on the page: `https://cdn.shopifycdn.net/s/files/1/1778/6615/files/e49fc046e9f2147a82b805f55dbfe02b_18b9e8b2-c209-49e7-b909-497e9e58733e_1200x1200.jpg`)

Test conditions: **4.0 V**, prop **GF31mm-3B 1219** (Gemfan 1219 31mm **tri-blade** — the Air65/Meteor65 stock prop; BetaFPV publishes no 2-blade 31mm data). Throttle% and RPM columns are blank in the datasheet (rows are indexed by current). Remark on sheet: "The above data represents the test samples only."

**0802SE 19500KV + GF31mm-3B 1219 @ 4V** (verbatim: Current A | Input W | Thrust g | Efficiency g/W):

| Current (A) | Input (W) | Thrust (g) | Eff (g/W) |
|---|---|---|---|
| 0.5 | 2.00 | 2.8 | 1.40 |
| 1.0 | 4.00 | 7.2 | 1.80 |
| 1.5 | 6.00 | 11.6 | 1.93 |
| 2.0 | 8.00 | 16.0 | 2.00 |
| 2.5 | 10.00 | 20.7 | 2.07 |
| 3.0 | 12.00 | 24.2 | 2.02 |
| 3.1 (max) | 12.40 | 24.6 | 1.98 |

Same motor, other props (max rows): GF35mm-3B: 3.4 A / 13.60 W / **30.6 g**; GF40mm-2B 1610: 3.7 A / 14.80 W / **33.5 g**.

**0802SE 23000KV + GF31mm-3B 1219 @ 4V**: 0.5A/2.0W/3.0g; 1.0A/4.0W/7.2g; 1.5A/6.0W/11.3g; 2.0A/8.0W/17.2g; 2.5A/10.0W/21.8g; 3.0A/12.0W/25.4g; 3.3A/13.2W/**27.4g** max. (GF35-3B max: 3.7A/14.8W/32.6g; GF40-2B max: 4.0A/16.0W/35.3g.) Efficiency cells in this lower table print to 1 decimal and a couple were hard to resolve at image resolution — derive as thrust/power (e.g. 27.4/13.2 = 2.08 g/W); all other columns cross-check arithmetically.

### B. Independent bench test (MicroFPVLab — site is dead, recovered via Wayback Machine)
Source: https://microfpvlab.com/articles/betafpv-0603-and-0802se-motors-thrust-test/ (offline; archived copy: `http://web.archive.org/web/20210613170337/https://microfpvlab.com/articles/betafpv-0603-and-0802se-motors-thrust-test/`, data image archived at `https://web.archive.org/web/20210210141838if_/https://images.ctfassets.net/cpt2rtrrbdcy/5Kl4Hyp8fyyn9VUKCETJqn/b9bc6bf6b3235b4d9fd5d895d8fd61ad/screencapture-localhost-8000-thrust-tests-2020-11-06-20_44_38.png`)

Test: **Gemfan T1219-3 prop, 1S held at 4.2 V**, indexed by ESC signal (1150–1750 µs ≈ 0–100% in 25% steps). Motors supplied by BetaFPV; static bench test.

**BetaFPV 0802SE 19500KV + Gemfan T1219-3 @ 4.2V** (verbatim):

| ESC (µs) | Thrust (gf) | Current (A) | Voltage (V) | Power (W) | Eff (gf/W) |
|---|---|---|---|---|---|
| 1150 | 2.1 | 0.7 | 4.2 | 2.9 | 0.7 |
| 1300 | 5.5 | 1.2 | 4.2 | 5.0 | 1.1 |
| 1450 | 10.5 | 1.7 | 4.2 | 7.1 | 1.5 |
| 1600 | 16.6 | 2.3 | 4.2 | 9.7 | 1.7 |
| 1750 | 22.1 | 2.9 | 4.2 | 12.2 | 1.8 |

**0802SE 22000KV** same test: 1150µs: 2.1g/0.7A; 1300: 5.8g/1.2A; 1450: 10.6g/1.6A; 1600: 15.8g/2.2A; 1750: **22.9g/2.8A/11.8W/1.9 g/W**. (Article also has 0603 16000KV → 17.9g max and 0603 19000KV → 22.0g max, same prop/voltage.)

miniquadtestbench.com has no whoop-class (08xx) motors — NOT FOUND there.

## 2) GEPRC SPEEDX2 2105.5 2650KV @ 4S

Source: official GEPRC "MOTOR DATA TABLE" image on the product page https://geprc.com/product/geprc-speedx2-2105-5-2450kv-2650kv-3450kv-motor/ (data image: `https://geprc.com/wp-content/uploads/2022/02/21.png`). GEPRC only publishes **50% and 100%** throttle rows.

**Key caveat: GEPRC publishes NO 90 mm / 3.5″ prop data for the 2650KV** (the GFD90×3 row exists only in the 3450KV table). Nearest published props for 2650KV at 4S (16 V): Gemfan 4024R (4″) and HQ T5×3R. The user's exact combo (2650KV + HQProp 90mm @ 4S) is **NOT FOUND** anywhere I searched (MQTB, shops, forums) — GEPRC pairs this motor + HQ D-T90MM in the CineLog35 V3, but publishes no bench table for it.

**SPEEDX2 2105.5 2650KV** (verbatim; Voltage | Throttle | Current A | Thrust g | Power W | Eff g/W | Temp):

| Prop | V | Thr | A | Thrust (g) | W | g/W | Temp |
|---|---|---|---|---|---|---|---|
| GF D76 | 24 | 50% | 5.7 | 350 | 136.8 | 2.558 | 76°C |
| GF D76 | 24 | 100% | 24.1 | 926 | 578.4 | 1.601 | |
| GF D76×5 | 24 | 50% | 6.9 | 372 | 165.6 | 2.246 | 78°C |
| GF D76×5 | 24 | 100% | 25.9 | 973 | 621.6 | 1.565 | |
| GF4024R | 12 | 50% | 2.4 | 140 | 28.8 | 4.861 | 51°C |
| GF4024R | 12 | 100% | 11.3 | 450 | 135.6 | 3.319 | |
| **GF4024R** | **16 (4S)** | **50%** | **3.6** | **231** | **57.6** | **4.010** | 56°C |
| **GF4024R** | **16 (4S)** | **100%** | **17.6** | **725** | **281.6** | **2.575** | |
| HQT5×3R | 12 | 50% | 4.1 | 258 | 49.2 | 5.244 | 60°C |
| HQT5×3R | 12 | 100% | 18.8 | 707 | 225.6 | 3.134 | |
| **HQT5×3R** | **16 (4S)** | **50%** | **5.9** | **396** | **94.4** | **4.195** | 75°C |
| **HQT5×3R** | **16 (4S)** | **100%** | **27.8** | **1059** | **444.8** | **2.381** | |
| GF5125R | 16 | 100% | 28.5 | 1113 | 456.0 | 2.441 | 76°C |
| GF6026 | 16 | 100% | 34.9 | 1304 | 558.4 | 2.335 | 84°C (HOT) |

(2450KV table on same image, e.g. HQT5×3R @16V 100%: 25.3A/984g/404.8W; GF6026 @16V 100%: 31.7A/1210g/507.2W — matches its 31.7A/507W spec. 3450KV table includes **GFD90×3**: 12V 100%: 24.8A/683g/297.0W/2.295; 16V 100%: 34.9A/1007g/558.4W/1.803, 83°C HOT.)

**6S 1850KV variant: NOT FOUND** — GEPRC makes no 2105.5 1850KV; closest sibling is the SPEEDX2 **2107.5 1960KV** (https://geprc.com/product/geprc-speedx2-2107-5-1960kv-2450kv-motors/). Note GEPRC itself tested the 2650KV at 24V (6S) with 76mm props only (table above). MQTB has no 2105.5-class test (proxy gap).

## 3) iFlight XING-E Pro 2207 1800KV @ 6S — FULL official table found

Source: iFlight product page https://shop.iflight.com/xing-e-pro-2207-2-6s-fpv-nextgen-motor-pro874 — datasheet image `https://shop.iflight.com/image/catalog/TEST%20REPORT/XING-E-Pro-2207-1800.png`. All tests at **24 V (6S)**. The **5.1×3.1×3** prop is iFlight's Nazgul F5 5140 tri-blade (the requested prop). Verbatim:

**Prop 5.1×3.1×3 (Nazgul F5), 24V** — temp after 1 min full throttle: 47°C

| Throttle | Current (A) | Thrust (g) | Power (W) | Eff (g/W) |
|---|---|---|---|---|
| 50% | 6.00 | 593 | 144.0 | 4.118 |
| 60% | 9.20 | 767 | 220.8 | 3.474 |
| 70% | 13.33 | 1069 | 319.9 | 3.342 |
| 80% | 18.55 | 1262 | 445.2 | 2.835 |
| 90% | 23.88 | 1405 | 573.1 | 2.452 |
| 100% | 29.88 | **1603** | 717.1 | 2.235 |

Other props, same sheet (50%→100%):
- **5050** (53°C): 6.53A/617g/156.7W → 33.28A/**1613g**/798.7W/2.020; intermediate: 60% 10.2A/797g, 70% 14.81A/1094g, 80% 20.62A/1286g, 90% 26.62A/1422g
- **5045** (45°C): 5.6A/602g/134.4W → 27.48A/**1598g**/659.5W/2.423 (60% 8.2A/773g; 70% 12.27A/1084g; 80% 16.55A/1253g; 90% 21.42A/1399g)
- **5043** (49°C): 6.2A/589g → 29.95A/**1567g**/718.8W/2.180 (60% 9.33A/753g; 70% 13.75A/1058g; 80% 18.35A/1231g; 90% 23.48A/1372g)
- **6045** (56°C): 7.73A/801g → 35.22A/**1899g**/845.3W/2.247 (60% 11.8A/1005g; 70% 16.68A/1256g; 80% 22.42A/1495g; 90% 29.08A/1685g) — this 100% row is the spec-sheet "Peak Current 35.22A / Max Watt 845.3W".

Independent cross-check (same class, 6S): MQTB **Sunnysky Edge Racing E-R2207 1800KV** — "Max measured thrust was 2098 g … pulling a steady 46 amps" (https://www.miniquadtestbench.com/sunnysky-e-r2207-1800kv.html; full curves in the motor explorer at https://miniquadtestbench.com/motor-explorer.html — explorer data is JS/chart-only, not extractable as text).

## 4) Flywoo NIN 2806.5 @ 6S with 7×4×3

- **Note: Flywoo's motor is 1350KV (and 1750KV), not 1300KV.** The NIN 2806.5 V2 is discontinued — it is gone from flywoo.net's catalog, the old product page (`https://flywoo.net/products/nin-2806-5-v2-cinematic-fpv-motor-gold`) now redirects to the homepage, and its datasheet images were deleted from Flywoo's CDN and were never archived. **Full manufacturer thrust table: NOT FOUND.**
- Only published max point (1350KV): **2549 g thrust with 7×5.6 prop, 33.9 A, 814 W @ 24 V (6S)** — republished at https://brushlessmotorsparade.com/brushless-motor/flywoo-nin-28065-v2-for-mrcroc-hd-freestyle-long-range-rc-drone-1350kv (GetFPV listing https://www.getfpv.com/flywoo-nin-2806-5-v2-1350kv-1750kv-fpv-motor.html carries specs only: 28mm/6.5mm stator, M5 shaft, 46g, 3–6S, "Version 2 details coming soon!").

**PROXY (clearly labeled):** T-Motor **F90 2806.5 1300KV** — same stator size, near-identical KV — official T-Motor test with **HQ 7040×3 prop @ 6S** (exactly the requested 7×4×3 class). Source: https://www.ligpower.com/product/f90-fpv-motor.html (T-Motor dealer page republishing the factory test report; also on https://tmotorhobby.com/goods-1057-T-Motor+F90+28065+Long+Range+Motor+-+1300KV1500KV1950KV.html as images). Verbatim:

| Throttle | Thrust (g) | Voltage (V) | Current (A) | RPM | Power (W) | Eff (g/W) |
|---|---|---|---|---|---|---|
| 30% | 353.46 | 24.24 | 2.14 | 8192 | 51.97 | 6.80 |
| 35% | 478.74 | 24.22 | 3.31 | 9342 | 80.15 | 5.97 |
| 40% | 596.38 | 24.19 | 4.55 | 10488 | 110.13 | 5.42 |
| 45% | 758.30 | 24.15 | 6.71 | 11716 | 162.08 | 4.68 |
| 50% | 947.57 | 24.10 | 8.83 | 12801 | 212.90 | 4.45 |
| 55% | 1131.80 | 24.06 | 11.29 | 13891 | 271.71 | 4.17 |
| 60% | 1290.19 | 24.01 | 14.27 | 14807 | 342.61 | 3.77 |
| 70% | 1585.74 | 23.90 | 20.64 | 16402 | 493.17 | 3.22 |
| 80% | 1865.32 | 23.78 | 27.73 | 17739 | 659.40 | 2.83 |
| 90% | 2210.20 | 23.63 | 36.73 | 18865 | 867.82 | 2.55 |
| 100% | **2360.61** | 23.48 | 45.11 | 19617 | 1059.16 | 2.23 |

- **Explorer LR4 (V2) alternative:** it uses the **NIN 1404 V2 2750KV** (4–6S), not a 3850KV (1404 V2 KVs are 2750/3750/4850). Flywoo page: https://flywoo.net/products/nin-1404-v2-ultralight-fpv-motor (specs: 9.5g, 400mΩ, idle 0.34A@10V; description thrust images are product photos only — no table found). An independent test entry exists at https://database.tytorobotics.com/motors/447/flywoo-nin-1404-v2-2750kv (RCbenchmark/Tyto database), but the data is JS-rendered and could not be extracted — flagged as a lead, numbers NOT extracted.

## Reliability notes
- All tables above were read from manufacturer datasheet images via browser screenshots; every row passes the internal arithmetic check (V×A = W and g/W × W = g), and max rows match the motors' published peak-current/power specs, so transcription is verified — no numbers were inferred or fabricated.
- Voltages: BetaFPV tests at a fixed 4.0 V; MicroFPVLab at 4.2 V; GEPRC at 12/16/24 V; iFlight at 24 V; T-Motor under sag (24.24→23.48 V).
- Chris Rosser/AOS: no published bench sheet found for any of these four exact motors (his testing covers props and other motor lines) — NOT FOUND.

Sources: [BetaFPV 0802SE](https://betafpv.com/products/0802se-22000kv-brushless-motors) · [MicroFPVLab via Wayback](http://web.archive.org/web/20210613170337/https://microfpvlab.com/articles/betafpv-0603-and-0802se-motors-thrust-test/) · [GEPRC SPEEDX2 2105.5](https://geprc.com/product/geprc-speedx2-2105-5-2450kv-2650kv-3450kv-motor/) · [iFlight XING-E Pro 2207](https://shop.iflight.com/xing-e-pro-2207-2-6s-fpv-nextgen-motor-pro874) · [MQTB Sunnysky E-R2207](https://www.miniquadtestbench.com/sunnysky-e-r2207-1800kv.html) · [T-Motor F90 (ligpower)](https://www.ligpower.com/product/f90-fpv-motor.html) · [GetFPV NIN 2806.5 V2](https://www.getfpv.com/flywoo-nin-2806-5-v2-1350kv-1750kv-fpv-motor.html) · [brushlessmotorsparade NIN 2806.5](https://brushlessmotorsparade.com/brushless-motor/flywoo-nin-28065-v2-for-mrcroc-hd-freestyle-long-range-rc-drone-1350kv) · [Flywoo NIN 1404 V2](https://flywoo.net/products/nin-1404-v2-ultralight-fpv-motor) · [Tyto/RCbenchmark 1404 V2](https://database.tytorobotics.com/motors/447/flywoo-nin-1404-v2-2750kv)


---

All research complete. Here is the full report.

---

# iFlight Nazgul5 V3 (6S) — Physical Specification Dossier for Simulation

**Recommendation: model the Nazgul5 V3 6S Analog.** Its official spec sheet (archived from shop.iflight.com) is the most complete, and the factory thrust tables for its exact motor (XING-E Pro 2207) were recovered in full. The Evoque F5 numbers (from Oscar Liang) are included as a cross-check. Note: iFlight has since delisted the Nazgul5 V3 product page (404s today); all official numbers below come from the Wayback Machine capture of 2024-11-29.

## 1. Summary spec table — Nazgul5 V3 6S Analog (official iFlight specs)

| Item | Value | Source |
|---|---|---|
| Dry weight (BNF, no battery) | **427 g** | iFlight product page (archived) |
| Takeoff weight (AUW) | **~652 g** with 6S 1400 mAh | iFlight product page (archived) |
| Battery weight (Fullsend 6S 1400 mAh 150C) | **225 ±2 g** (40.5×38.5×80 mm, XT60H) | iflight-rc.eu |
| Wheelbase (diagonal) | **245 ±2 mm**, True-X geometry | iFlight product page (archived) |
| Dimensions L×W×H | **173 × 173 × 34 ±2 mm** | iFlight product page (archived) |
| Motors | XING-E Pro 2207 **1800KV** (6S), 33.8 g each | iFlight motor page |
| Props | Nazgul F5 tri-blade, 5.1" × 3.5 pitch, **3.9 g/prop** | shop.iflight.com prop page |
| FC / ESC | BLITZ F722 / BLITZ **E55S 55A** 4-in-1 (E45S before Oct 17, 2023) | iFlight changelog (archived) |
| VTX | BLITZ Whoop 1.6W (PIT/25/400/800/1600 mW), **18.9 g** excl. antenna | iFlight product page (archived) |
| Camera | RaceCam R1, 1/1.8" starlight, 1200TVL, 2.1 mm lens, 165° horizontal FOV | xflight-fpv.com |
| Max speed / hover time | 190 km/h (manual) / ~7.5 min (6S 1400) | iFlight product page (archived) |
| HD (DJI O3) variant | AUW ~620 g, 130 km/h, ~8 min hover; dry weight **NOT FOUND** (O3 Air Unit itself = 36.4 g) | RDQ / FPV24 |

## 2. THRUST TABLES — factory test reports (verbatim)

iFlight's current site serves a corrupted/mismatched test-report image (it returns a 0702 whoop motor table). The original factory test-report JPGs were recovered from the Wayback Machine (capture 2022-09-25 of shop.iflight-rc.com) and transcribed from the images.

### XING-E Pro X2207 1800KV — tested at 24 V (6S). Columns: Throttle %, Current (A), Pull (g), Power (W), Efficiency (g/W). RPM column blank in factory sheet.

**5050 prop** (temp at full-throttle 1 min: 53°C)

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 6.53 | 617 | 156.7 | 3.937 |
| 60 | 10.2 | 797 | 244.8 | 3.256 |
| 70 | 14.81 | 1094 | 355.4 | 3.078 |
| 80 | 20.62 | 1286 | 494.9 | 2.599 |
| 90 | 26.62 | 1422 | 638.9 | 2.226 |
| 100 | 33.28 | 1613 | 798.7 | 2.019 |

**5.1×3.1×3 prop** (47°C) — closest to the stock Nazgul F5 5.1" tri-blade

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 6.0 | 593 | 144.0 | 4.118 |
| 60 | 9.2 | 767 | 220.8 | 3.474 |
| 70 | 13.33 | 1069 | 319.9 | 3.341 |
| 80 | 18.55 | 1262 | 445.2 | 2.835 |
| 90 | 23.88 | 1405 | 573.1 | 2.451 |
| 100 | 29.88 | 1603 | 717.1 | 2.235 |

**5045 prop** (45°C)

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 5.6 | 602 | 134.4 | 4.479 |
| 60 | 8.2 | 773 | 196.8 | 3.928 |
| 70 | 12.27 | 1084 | 294.5 | 3.681 |
| 80 | 16.55 | 1253 | 397.2 | 3.155 |
| 90 | 21.42 | 1399 | 514.1 | 2.721 |
| 100 | 27.48 | 1598 | 659.5 | 2.423 |

**5043 prop** (49°C)

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 6.2 | 589 | 148.8 | 3.958 |
| 60 | 9.33 | 753 | 223.9 | 3.363 |
| 70 | 13.73 | 1058 | 329.5 | 3.211 |
| 80 | 18.35 | 1231 | 440.4 | 2.795 |
| 90 | 23.48 | 1372 | 563.5 | 2.435 |
| 100 | 29.95 | 1567 | 718.8 | 2.180 |

**6045 prop** (56°C)

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 7.73 | 801 | 185.5 | 4.318 |
| 60 | 11.8 | 1005 | 283.2 | 3.549 |
| 70 | 16.68 | 1256 | 400.3 | 3.137 |
| 80 | 22.42 | 1495 | 538.1 | 2.778 |
| 90 | 29.08 | 1685 | 697.9 | 2.414 |
| 100 | 35.22 | 1899 | 845.3 | 2.247 |

### XING-E Pro X2207 2750KV — tested at 16 V (4S)

**5050** (70°C): 50% 10.6A 612g 169.6W 3.608 | 60% 15.88 799 254.1 3.145 | 70% 22.42 998 358.7 2.782 | 80% 30.48 1195 487.7 2.450 | 90% 38.68 1315 618.9 2.125 | 100% 47.77 1592 764.3 2.083
**5.1×3.1×3** (66°C): 50% 9.4 589 150.4 3.916 | 60% 14.07 767 225.1 3.407 | 70% 20.15 966 322.4 2.996 | 80% 27.28 1118 436.5 2.561 | 90% 34.68 1261 554.9 2.273 | 100% 43.23 1522 691.7 2.200
**5045** (60°C): 50% 8.73 541 139.7 3.873 | 60% 12.73 765 203.7 3.756 | 70% 18.28 974 292.5 3.330 | 80% 24.75 1157 396.0 2.922 | 90% 32.02 1298 512.3 2.534 | 100% 39.97 1556 639.5 2.433
**5043** (64°C): 50% 9.6 513 153.6 3.340 | 60% 14.2 726 227.2 3.195 | 70% 20.22 936 323.5 2.893 | 80% 27.15 1131 434.4 2.604 | 90% 34.48 1261 551.7 2.286 | 100% 42.77 1525 684.3 2.228
**6045** (73°C): 50% 11.73 723 187.7 3.852 | 60% 17.35 861 277.6 3.102 | 70% 24.48 1237 391.7 3.158 | 80% 32.28 1391 516.5 2.693 | 90% 40.7 1559 651.2 2.394 | 100% 50.03 1732 800.5 2.164

Third-party data: **NOT FOUND** — miniquadtestbench.com has no iFlight XING tests in its motor list, and no public text version of Chris Rosser data for this motor was located (his datasets are on YouTube/Patreon).

## 3. Motor details — XING-E Pro 2207 (factory datasheet, from test-report image + shop page)

- Configuration: **12N14P**, N52SH curved magnets, NSK 9×4×4 mm bearings, single-strand winding
- Stator: **Φ22 × 7 mm**; body **Φ28.5 × 19.7 mm** (33.1 mm tall incl. shaft per current shop page); shaft 4 mm steel, output thread M5, shaft protrusion 13.5 mm; mount 16×16 mm M3
- Weight: **33.8 g** incl. 150 mm 20AWG wires
- 1800KV: Rm **81.5 mΩ**, idle <1.2 A @10 V, 3–6S, max current (180 s) **35.22 A**, max continuous power (180 s) **845.3 W**
- 2750KV: Rm **41 mΩ**, idle <2.2 A, 2–4S, **50.03 A**, **800.5 W**
- 2450KV: Rm **46.8 mΩ**, peak 42.63 A, 682.1 W (shop.iflight.com text)
- Caution: RaceDayQuads' 1800KV listing erroneously shows the 2450KV electrical column (46.8 mΩ / 42.63 A) — use iFlight's own numbers.
- Dimension drawing: included in the archived test-report image (URL in Sources); body Φ26.9±0.05, length 19.6±0.2 mm.

## 4. Props — Nazgul F5

- Model **Nazgul F5 (5135)**: 5.1" diameter, 3.5" pitch, 3 blades, polycarbonate, **3.9 g per prop**, 5 mm bore, 13 mm hub dia × 6.3 mm hub height. (Nazgul **R5** 5136 = 5.1×3.6×3 is the racing variant — the "5.1x3.6x3" designation belongs to R5, not the stock F5.)
- Prop clearance: **NOT FOUND** as published. Computed from geometry: 245 mm True-X → adjacent motor spacing ≈ 173 mm; 5.1" (129.5 mm) props → ≈ **43.7 mm tip-to-tip clearance** (derived, not factory).

## 5. Battery

- Recommended: **6S 1400 mAh** (iFlight spec page references AUW with it). iFlight Fullsend 6S 1400 mAh **150C**, 22.2 V, **XT60H**, **225 ±2 g**, 40.5×38.5×80 mm. Successor: Fullsend 6S 1480 mAh 150C.

## 6. ESC / FC / firmware

- Stack: **BLITZ F722 FC + BLITZ E55S 55A 4-in-1 ESC** (units before 2023-10-17 shipped E45S 45A; HD O3 variant listings show E45S 45A)
- Betaflight target: **IFLIGHT_BLITZ_F722**
- Factory CLI dumps / wiring diagrams (incl. default PIDs/rates per model): iFlight Google Drive database — https://drive.google.com/drive/folders/1r3MNTBNYSzGeRXQg45j4IJVoW1Xjk7Y0 (linked from iFlight Freshdesk article). Specific PID values were not transcribable from text sources — retrieve the per-model .txt from that Drive. iFlight ships with factory PID+filter tune, Angle mode enabled by default.

## 7. Camera / VTX / RX

- Analog camera: **RaceCam R1** — 1/1.8" starlight sensor, 1200TVL, 2.1 mm lens, **FOV 165° (horizontal)**, 4:3 & 16:9, 19×19 mm; listed weight 29 g (retailer figure, likely incl. packaging/case — treat with caution)
- VTX: **BLITZ Whoop 1.6W** — 7–34 V in, MMCX, 40ch, PIT/25/400/800/1600 mW, 30.5×30.5 mount, **18.9 g** excl. antenna, IRC Tramp telemetry
- HD variant: **DJI O3 Air Unit** (~36.4 g) instead of camera+VTX
- RX: BNF options PNP / **ELRS 2.4 GHz** / TBS Crossfire; iFlight ELRS RX weight contribution: **NOT FOUND** (sub-gram class)

## 8. Cross-check — Nazgul Evoque F5 (Oscar Liang, measured)

Dry **421 g** (no battery/GoPro); **780 g** with 6S 1100 mAh + GoPro 7. SucceX-E Mini F7 + 45A BLHeli32, XING-E Pro 2207 (4S 2750KV / 6S 1800KV), Caddx Polar + Vista, Nazgul F5 props. Arms **6 mm**, bottom plate 2.5+3 mm, top 2 mm. For the Nazgul5 V3 frame, firstquadcopter reports arms 5 mm, top 2.5 mm, bottom 3 mm, frame ~180 g — note this review describes a DIY build (XING2 2207 1855KV, 443 g dry), not the BNF.

## Sources

- Official Nazgul5 V3 specs (archived): https://web.archive.org/web/20241129032117/https://shop.iflight.com/Nazgul5-Analog-V3-6S-BNF-Pro1966
- Motor page (live): https://shop.iflight.com/xing-e-pro-2207-2-6s-fpv-nextgen-motor-pro874
- **Factory thrust tables (archived images):** 1800KV: https://web.archive.org/web/20220925201451id_/https://shop.iflight-rc.com/image/catalog/product/XING-E-Pro-2207/1800KV.jpg ; 2750KV: https://web.archive.org/web/20220925201446id_/https://shop.iflight-rc.com/image/catalog/product/XING-E-Pro-2207/2750KV.jpg ; 2450KV: https://web.archive.org/web/20220925201504id_/https://shop.iflight-rc.com/image/catalog/product/XING-E-Pro-2207/2450KV.jpg
- Props: https://shop.iflight.com/nazgul-5140-tri-blades-cw-ccw-propellers-3sets-6-pairs-pro964
- Battery: https://iflight-rc.eu/en-ch/products/fullsend-6s-1400mah-150c-battery
- Analog BNF retailer spec: https://www.racedayquads.com/products/iflight-bnf-nazgul5-v3-6s-5-freestyle-analog-quad-choose-receiver
- HD O3 variant: https://www.racedayquads.com/products/iflight-bnf-nazgul5-v3-hd-6s-5-freestyle-quad-w-dji-o3-air-unit-micro-cam-choose-receiver and https://www.fpv24.com/en/iflight/iflight-nazgul-5-v3-hd-dji-o3-air-unit-fpv-copter-6s-tbs-crossfire
- Camera: https://xflight-fpv.com/product/iflight-racecam-r1-1200tvl/
- Motor (UK retailer, non-Pro XING-E): https://www.quadcopters.co.uk/iflight-xing-e-2207-motor-2-6s
- Evoque F5 review: https://oscarliang.com/iflight-nazgul-evoque-f5/
- Nazgul5 V3 frame review: https://www.firstquadcopter.com/reviews/iflight-nazgul5-v3/
- Factory dumps article: https://iflightrc.freshdesk.com/support/solutions/articles/48001148115-firmware-wiring-factory-dumps (Drive: https://drive.google.com/drive/folders/1r3MNTBNYSzGeRXQg45j4IJVoW1Xjk7Y0)

**Key caveats:** iFlight's live test-report image URLs currently serve the wrong motor's data (a whoop motor table) — only the 2022 archived JPGs are correct. RDQ's 1800KV listing mixes in 2450KV electrical specs. HD-variant dry weight and ELRS RX weight were not published anywhere found.


---

All research complete. Here is the full report.

---

# 5″ Freestyle FPV Quad Spec Report — **T-Motor FT5 MKII V2 HD** (chosen)

## Selection rationale

**Chosen: T-Motor FT5 MKII V2 HD** (6S primary / 4S variant). T-Motor publishes a complete factory bench test report for the exact stock motor (Velox V2306 V2) — throttle 50–100% in 5% steps with thrust/voltage/current/RPM/power/efficiency/temperature for 4 props at both stock cell counts — plus full motor electrical specs (poles, internal resistance, idle/peak current) and an official dimensioned motor drawing. Drone-level dry weight, body size, and wheelbase are published by both T-Motor and GetFPV.

**Rejected:**
- **Axisflying Manta5 / KOLAS 5″** — no manufacturer bench thrust tables published anywhere for the stock AF227 motors; product pages give only frame/build info.
- **Emax Hawk Pro** — good drone-level specs (265 g, 210 mm) but the stock Pulsar 2306 motor's official pages (emaxmodel.com, emax-usa.com) carry only mechanical specs and marketing infographics, **no thrust table**; MQTB only covers the related (non-identical) ECO 2306.
- **Emax Hawk Apex 5″** — same Emax thrust-table gap, and fewer first-party numbers than the Hawk Pro.

## 0. Identity

| Item | Value | Source |
|---|---|---|
| Model | T-Motor FT5 MKII (V2) HD Freestyle PNP Drone, 5″ | GetFPV listing / T-Motor official spec image |
| Versions | 6S (Velox V2 2306 1950KV) / 4S (Velox V2 2306 2400KV) | GetFPV 6S + 4S listings; tmotorhobby.com FT5 MKII POLAR listing |
| Official drone pages | store.tmotor.com FT5 MKII RTF (id=1169, now 404); live mirror: t-hobby.com / tmotorhobby.com FT5 MKII POLAR | see sources |

## 1. Mass

| Item | Value | Source |
|---|---|---|
| Dry weight (incl. DJI Air Unit, w/o battery) | **424 g** | GetFPV 6S & 4S listings; T-Motor official spec image ("Weight: 424g (without battery)") |
| AUW (manufacturer takeoff weight) | **700 g with 4S battery / 720 g with 6S battery** ("Subject to actual take-off weight") | T-Motor V2306 V2 motor page (t-hobby.com) |
| Battery weight | **NOT FOUND** as an explicit figure. Implied allowance from official numbers: 720 − 424 ≈ **296 g** (6S), 700 − 424 ≈ **276 g** (4S) | derived from the two rows above |

## 2. Geometry

| Item | Value | Source |
|---|---|---|
| Wheelbase | **232 mm** | GetFPV MKII V2 listings |
| Body size (L×W×H) | **233 × 225 × 67 mm** | GetFPV + T-Motor official spec image |
| Arm thickness | MKII: **NOT FOUND**; original FT5 frame: **5 mm** (baseplate 2 mm, roof 2 mm, frame 126.6 g incl. prints/screws, frame size 205×188×41 mm, wheelbase 225 mm) | GetFPV FT5 frame listing / search summary |
| Frame dimension drawing | **NOT FOUND** (frame pages contain marketing images only). Motor dimension drawing exists (URL in §3) | — |

## 3. Motors — T-Motor Velox V2306 V2 (official spec blocks, verbatim)

| Spec | KV1950 (6S version) | KV2400 (4S version) |
|---|---|---|
| Configuration | 12N14P | 12N14P |
| Stator | 2306 (marketed); motor dimension ø27.9 × 30.3 mm | same |
| Internal resistance | **64 mΩ** | **49 mΩ** |
| Shaft | 4 mm | 4 mm |
| Lead | 20# 150 mm | 20# 150 mm |
| Weight | **32 g incl. cable / 28.2 g excl. cable** | 32 g / 28.2 g |
| Rated voltage | 5–6S LiPo | 4S LiPo |
| Idle current (10V) | 1.35 A | 1.85 A |
| Max power (60 s) | 850 W | 494 W |
| Peak current (60 s) | 38.1 A | 34.1 A |
| Mount | 16×16 mm, 4-M3 (drawing: Ø16 bolt circle, length 30.3, shaft 12/7 mm, Ø27.9) | same |

Official drawing + spec image: https://img.staticdj.com/9f3891504cc38917be70d987b821aa0d.jpeg (from t-hobby.com V2306 V2 product page).

## 4. Props

| Item | Value | Source |
|---|---|---|
| Stock prop | **T-Motor Blackbird T4943** — 4.9 × 4.3 × 3 (tri-blade), PC, POPO compatible, 5 mm shaft hole, **3.59 g/prop** | GetFPV T4943 listing / MyFPV |
| T-Motor's listed compatible prop for the motor | T5143S (5.1×4.3×3) | t-hobby.com V2306 V2 page |

## 5. THRUST DATA — T-Motor official test report, Velox V2306 V2 (verbatim)

Source images (t-hobby.com V2306 V2 product page test report): https://img.staticdj.com/8d747a89940f78c9507ded596ef5c25b.jpeg, https://img.staticdj.com/d58ef1e562fe52ee74570f1f49022a10.jpeg, https://img.staticdj.com/d72063faa108f336e5b05cbc57a94fda.jpeg, https://img.staticdj.com/3b07b82b97ea201553b3c9328b676773.jpeg
Note printed on report: "Motor temperature is motor surface temperature @100% throttle running 1 min. Data based on benchtest, for reference only."
**Gap:** the stock T4943 prop itself is NOT in the manufacturer report (NOT FOUND); closest is T-Motor's recommended T5143S. Mini Quad Test Bench has **no entry** for the Velox V2306 V2.

### KV1950 @ 6S (stock 6S motor) — T5143S prop (motor temp 89 °C, ambient 25 °C)

| Throttle | Thrust (g) | Voltage (V) | Current (A) | RPM | Power (W) | Eff (g/W) |
|---|---|---|---|---|---|---|
| 50% | 533.88 | 23.76 | 7.85 | 18791 | 186.44 | 2.86 |
| 55% | 615.65 | 23.65 | 9.60 | 20113 | 227.13 | 2.71 |
| 60% | 721.05 | 23.55 | 11.95 | 21729 | 281.53 | 2.56 |
| 65% | 825.15 | 23.47 | 14.38 | 23096 | 337.53 | 2.44 |
| 70% | 919.54 | 23.38 | 17.01 | 24537 | 397.71 | 2.31 |
| 75% | 1021.85 | 23.26 | 19.73 | 25583 | 458.91 | 2.23 |
| 80% | 1110.25 | 23.14 | 22.42 | 26725 | 518.96 | 2.14 |
| 85% | 1208.75 | 23.02 | 25.25 | 27895 | 581.29 | 2.08 |
| 90% | 1305.38 | 22.87 | 28.51 | 28947 | 651.99 | 2.00 |
| 95% | 1369.33 | 22.68 | 31.88 | 29677 | 723.14 | 1.89 |
| 100% | **1485.74** | 22.51 | 34.85 | 30624 | 784.40 | 1.89 |

### KV1950 @ 6S — T5146 (93 °C), T5147 (98 °C), T5150 (101 °C)

T5146:

| Throttle | Thrust | V | A | RPM | W | g/W |
|---|---|---|---|---|---|---|
| 50% | 616.60 | 23.75 | 8.50 | 18266 | 201.76 | 3.06 |
| 55% | 722.62 | 23.67 | 10.59 | 19637 | 250.72 | 2.88 |
| 60% | 835.76 | 23.55 | 13.00 | 21138 | 306.03 | 2.73 |
| 65% | 957.14 | 23.42 | 15.74 | 22419 | 368.80 | 2.60 |
| 70% | 1073.92 | 23.31 | 18.77 | 23672 | 437.64 | 2.45 |
| 75% | 1172.42 | 23.20 | 21.63 | 24803 | 501.71 | 2.34 |
| 80% | 1262.19 | 23.07 | 24.70 | 25872 | 569.78 | 2.22 |
| 85% | 1351.60 | 22.96 | 27.23 | 26661 | 625.11 | 2.16 |
| 90% | 1454.35 | 22.77 | 30.78 | 27623 | 700.83 | 2.08 |
| 95% | 1479.07 | 22.56 | 34.34 | 28330 | 774.67 | 1.91 |
| 100% | **1587.53** | 22.37 | 36.78 | 29002 | 822.80 | 1.93 |

T5147:

| Throttle | Thrust | V | A | RPM | W | g/W |
|---|---|---|---|---|---|---|
| 50% | 621.84 | 23.73 | 8.87 | 18082 | 210.34 | 2.96 |
| 55% | 725.17 | 23.64 | 11.05 | 19318 | 261.20 | 2.78 |
| 60% | 833.90 | 23.51 | 13.42 | 20730 | 315.43 | 2.64 |
| 65% | 955.95 | 23.39 | 16.30 | 22182 | 381.22 | 2.51 |
| 70% | 1076.98 | 23.27 | 19.36 | 23396 | 450.49 | 2.39 |
| 75% | 1189.15 | 23.15 | 22.49 | 24445 | 520.81 | 2.28 |
| 80% | 1277.95 | 23.03 | 25.57 | 25423 | 588.85 | 2.17 |
| 85% | 1368.04 | 22.90 | 28.36 | 26134 | 649.47 | 2.11 |
| 90% | 1472.39 | 22.72 | 31.67 | 26945 | 719.45 | 2.05 |
| 95% | 1550.63 | 22.50 | 35.40 | 27712 | 796.77 | 1.95 |
| 100% | **1636.53** | 22.30 | 37.98 | 28091 | 846.97 | 1.93 |

T5150:

| Throttle | Thrust | V | A | RPM | W | g/W |
|---|---|---|---|---|---|---|
| 50% | 628.08 | 23.75 | 8.77 | 18155 | 208.19 | 3.02 |
| 55% | 729.41 | 23.66 | 10.95 | 19471 | 259.03 | 2.82 |
| 60% | 845.26 | 23.57 | 13.48 | 20898 | 317.63 | 2.66 |
| 65% | 972.00 | 23.41 | 16.45 | 22235 | 385.09 | 2.52 |
| 70% | 1084.13 | 23.29 | 19.29 | 23425 | 449.31 | 2.41 |
| 75% | 1189.73 | 23.17 | 22.39 | 24521 | 518.68 | 2.29 |
| 80% | 1298.24 | 23.02 | 25.65 | 25427 | 590.35 | 2.20 |
| 85% | 1378.26 | 22.89 | 28.32 | 26173 | 648.32 | 2.13 |
| 90% | 1477.09 | 22.71 | 31.64 | 26949 | 718.68 | 2.06 |
| 95% | 1542.95 | 22.50 | 35.39 | 27688 | 796.30 | 1.94 |
| 100% | **1656.31** | 22.31 | 38.10 | 28284 | 849.84 | 1.95 |

### KV2400 @ 4S (stock 4S motor) — T5143S (full) + 100% rows for other props

T5143S:

| Throttle | Thrust | V | A | RPM | W | g/W |
|---|---|---|---|---|---|---|
| 50% | 390.06 | 15.80 | 7.07 | 16363 | 111.65 | 3.49 |
| 55% | 462.78 | 15.73 | 9.08 | 17656 | 142.83 | 3.24 |
| 60% | 528.16 | 15.66 | 10.87 | 18834 | 170.18 | 3.10 |
| 65% | 594.33 | 15.59 | 12.82 | 19907 | 199.79 | 2.97 |
| 70% | 670.27 | 15.53 | 15.21 | 21130 | 236.29 | 2.84 |
| 75% | 739.42 | 15.35 | 17.49 | 21963 | 268.42 | 2.75 |
| 80% | 805.43 | 15.21 | 20.06 | 23013 | 305.13 | 2.64 |
| 85% | 867.32 | 15.10 | 22.70 | 23849 | 342.78 | 2.53 |
| 90% | 939.44 | 15.00 | 24.83 | 24501 | 372.59 | 2.52 |
| 95% | 998.49 | 14.84 | 27.10 | 25213 | 402.27 | 2.48 |
| 100% | **1083.73** | 14.70 | 30.12 | 26144 | 442.66 | 2.45 |

100% rows, other props @4S: T5146 — 1205.47 g, 14.60 V, 32.64 A, 24941 RPM, 476.72 W, 2.53 g/W (98 °C); T5147 — 1221.31 g, 14.51 V, 34.10 A, 24526 RPM, 494.95 W, 2.47 g/W (101 °C); T5150 — 1242.15 g, 14.55 V, 33.55 A, 24623 RPM, 488.04 W, 2.55 g/W (102 °C). (Ambient 19 °C for 4S tests.)

Third-party corroboration (DroneHiTech, F60 Pro IV — the original FT5 V1 motor, RCBenchmark 1520 + Aikon 35A): 4S 2550KV + HQ5×4: 1436 g @ 45.64 A / 728 W; 6S 1750KV + HQ5×4: 1650 g @ 35.36 A / 869 W.

## 6. Battery (manufacturer recommendation, verbatim from V2306 V2 page)

- "Battery: 4S 1550Mah 120C / 6S 1300Mah 120C"
- "Takeoff Weight: 700g with 4S Battery / 720g with 6S Battery (Subject to actual take-off weight)"
- Connector: **NOT FOUND** in published specs (drone is sold PNP without battery)
- Specific battery weight: **NOT FOUND** (see implied 276–296 g allowance in §1)

## 7. ESC / FC

| Item | Value | Source |
|---|---|---|
| FC | T-Motor **Pacer F7 single-sided** (30.5×30.5, 3-6S, 5V/3A BEC, 6 UARTs, Betaflight OSD) | GetFPV listing; getfpv.com Pacer F7 page |
| ESC | T-Motor **Pacer P50A 4-in-1**, 50 A, BLHeli_32, 3-6S, 10V/2A BEC | GetFPV listing; getfpv.com P50A page |
| Betaflight target | **TMPACERF7** (referenced in betaflight/betaflight GitHub issue #10581 "T-Motor Pacer F7 HD - Target TMPACERF7") | GitHub |
| Factory Betaflight version / PID-rates CLI dump | **NOT FOUND** — no published factory diff/dump | — |

## 8. Camera (HD version: DJI FPV Camera on Air Unit)

- Sensor: **1/3.2″ CMOS, 4 MP**; FOV: **150° diagonal / 122° horizontal / 93° vertical** (FirstQuadcopter FT5 HD article; DJI Digital FPV System specs page)
- Lens focal length/aperture: **NOT FOUND** in sources consulted
- POLAR variant substitutes the Caddx Polar (Vista) camera.

## 9. VTX / RX

- VTX/Camera: **DJI FPV Air Unit**, 5.725–5.850 GHz, low-latency mode 21–28 ms; weight **45.8 g** (unit with camera, per retailer spec sheets) — a significant chunk of the 424 g dry weight
- RX: **none — PNP** ("Receiver: PNP (No Receiver)"); RTF bundles offered with receiver options

## Sources

- GetFPV FT5 MKII V2 HD 6S (drone specs, verbatim spec list): https://www.getfpv.com/t-motor-ft5-mkii-v2-hd-5-6s-fpv-freestyle-drone-w-dji-air-unit-pnp.html
- GetFPV FT5 MKII V2 HD 4S: https://www.getfpv.com/t-motor-ft5-mkii-v2-hd-5-4s-fpv-freestyle-drone-w-dji-air-unit-pnp.html
- T-Motor official V2306 V2 motor page (specs, drawing, thrust report, battery/AUW recommendation): https://www.t-hobby.com/products/v2306-v2 (also https://store.tmotor.com/product/v2306-v2-fpv-motor.html)
- Thrust report images (official): https://img.staticdj.com/8d747a89940f78c9507ded596ef5c25b.jpeg · https://img.staticdj.com/d58ef1e562fe52ee74570f1f49022a10.jpeg · https://img.staticdj.com/d72063faa108f336e5b05cbc57a94fda.jpeg · https://img.staticdj.com/3b07b82b97ea201553b3c9328b676773.jpeg · drawing/specs: https://img.staticdj.com/9f3891504cc38917be70d987b821aa0d.jpeg
- T-Motor official FT5 MKII POLAR RTF (spec image with 424 g / body size / components): https://tmotorhobby.com/goods-1132-FT5+MKII+POLAR+FREESTYLE+RTF+Drone+DJI+Digital+HD.html and https://www.t-hobby.com/products/freestyle-ft5-mkii-polar-dji-digital-hd (spec image: https://img.staticdj.com/8a383e4d4400696fb21e4705132ce8af.jpeg)
- FT5 MKII frame (official): https://www.t-hobby.com/products/tmotor-ft5-mkii-fpv-drone-frame-for-fpv-racing
- Original FT5 frame (arm thickness 5 mm, 126.6 g, 225 mm): https://www.getfpv.com/t-motor-ft5-5-frame.html
- T4943 prop (3.59 g, 4.9×4.3×3): https://www.getfpv.com/t-motor-blackbird-t4943-propeller-set-of-4.html · https://www.myfpvstore.com/drone-propellers/4-inch-propellers/t-motor-blackbird-t4943-propeller-set-of-4-grey/
- Pacer F7 FC: https://www.getfpv.com/t-motor-pacer-f7-usb-c-flight-controller.html · official: https://store.tmotor.com/goods-1086-Pacer+F7+Single+Sided+Flight+Controller.html
- P50A ESC: https://www.getfpv.com/t-motor-p50a-3-6s-blheli-32-4-in-1-esc.html
- Betaflight target TMPACERF7: https://github.com/betaflight/betaflight/issues/10581
- DJI Air Unit specs: https://www.dji.com/fpv/specs · weight 45.8 g: https://www.defiancerc.com/products/dji-fpv-air-unit · FT5 HD camera FOV: https://www.firstquadcopter.com/news/t-motor-ft5-hd-5-1-fpv-drone/
- DroneHiTech F60 Pro IV thrust test (V1 FT5 motor, third-party): https://dronehitech.com/t-motor-f60-pro-iv-review-and-thrust-test/
- Rejection evidence — Emax Hawk Pro: https://emaxmodel.com/products/emax-hawk-pro-5-inch-4s-6s-fpv-racing-drone-bnf-f405-fc-35a-blheli_32-esc-pulsar-2306-1700kv-2400kv-motor-caddx-ratel-cam-25-200mw-vtx-bnf · Pulsar 2306 (no thrust data): https://emax-usa.com/products/pulsar-led-motor-2306-1700kv · MQTB ECO 2306: https://www.miniquadtestbench.com/emax-eco-2306-2400kv.html · Axisflying Manta5: https://axisflying.com/products/axisflying-manta5-5inch-fpv-freestyle-ture-x-frame-kit


---

# Cross-drone comparison (compiled)

| | Air65 (BetaFPV) | CineLog35 V2 (GEPRC) | FT5 MKII V2 (T-Motor) | Chimera7 Pro V2 (iFlight) | Nazgul5 V3 (iFlight, alternate) |
|---|---|---|---|---|---|
| Class | 65 mm 1S whoop | 3.5" 6S cinewhoop | 5" 6S freestyle | 7.5" 6S long-range | 5" 6S freestyle |
| Dry weight | 17.3 g | 285.8 g (O3) | 424 g | 705–725 g | 427 g |
| AUW | 24.4–25.6 g | ~494–512 g | 720 g (6S) | ~1621 g (8 Ah Li-Ion) | ~652 g |
| Wheelbase | 65 mm | 142 mm | 232 mm | 327 mm | 245 mm |
| Motor | 0702 II 23k–30k KV | SPEEDX2 2105.5 2650KV | Velox V2306 V2 1950KV | XING2 2809 1250KV | XING-E Pro 2207 1800KV |
| Poles | NOT FOUND (typ. 9N12P) | 12N14P (motor_poles 14) | 12N14P | 12N14P | 12N14P |
| Prop | 31 mm 3-blade (1.2×1.9) | DT90MMX3 90 mm 3" 3-blade | 5.1" 3-blade | HQ 7.5×3.7×3 | Nazgul F5 5.1×3.5 3-blade |
| Battery | 1S 260–300 mAh LiHV | 6S 1050–1300 mAh | 6S ~1300 (276–296 g allowance) | 6S 4–8 Ah Li-Ion | 6S 1400 mAh 150C |
| Camera FOV | 160° (axis unspec.) | 165° analog / 155° O3 (diag) | 155° (DJI, diagonal) | 155° (O4, diagonal) | 165° horizontal (RaceCam R1) |
| TWR (published) | 5.3–6.4 : 1 | from thrust table | from dyno table | from thrust table | from thrust table |
| Thrust bench data | factory load table (§ above) | full factory motor table | full factory dyno, 5% steps, 4S+6S | XING2 2809 datasheet table | XING-E 2207 full table |

## Mapping to sim DroneConfig (notes)

- `frame.wheelbase_m` ← wheelbase; `arm_length_m` = wheelbase/2.
- `total_mass_g` ← AUW (sim flies the whole pack); per-component masses are
  listed for moment-of-inertia work later.
- `motors[].kv`, `weight_g` direct; `resistance_ohm` is published for the
  XING2 2809 (65.46 mΩ interphase) — for the rest fit it from the thrust
  tables' current columns (the planned bench-calibration feature).
- `motors[].max_thrust` ← 100%-throttle grams from each thrust table.
- `props` ← diameter/pitch/blades direct. Pole counts feed motor_poles
  (audio eRPM + blackbox header).
- Camera FOV: sim `fov_deg` is DIAGONAL; the RaceCam R1's "165° horizontal"
  needs converting (~> 170° diagonal at 4:3) or just use 160 diagonal.
