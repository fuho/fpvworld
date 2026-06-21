# Real-Drone Reference Dossiers

Specifications for building simulation models of real FPV drones, researched
2026-06-11 (one per class, distinct manufacturers; a bonus 5" alternate).
Compiled from manufacturer pages, manuals, shop spec sheets, and bench thrust
databases — gaps are marked NOT FOUND rather than guessed.

Live sim configs that consume this data: [`frontend/drones/cinelog35_v2.json`](../../frontend/drones/cinelog35_v2.json),
[`air65.json`](../../frontend/drones/air65.json),
[`chimera7_pro.json`](../../frontend/drones/chimera7_pro.json),
[`ft5_mkii.json`](../../frontend/drones/ft5_mkii.json),
[`nazgul5_v3.json`](../../frontend/drones/nazgul5_v3.json).

BF-fidelity reference (PID/rate mapping): [`docs/dev/betaflight-alignment.md`](../dev/betaflight-alignment.md).

---

## Contents

1. [GEPRC CineLog35 V2](#geprc-cinelog35-v2)
2. [BetaFPV Air65 / Meteor65 Pro](#betafpv-air65--meteor65-pro)
3. [iFlight Chimera7 Pro V2](#iflight-chimera7-pro-v2)
4. [Flywoo NIN 2806.5 (proxy data)](#flywoo-nin-28065)
5. [iFlight Nazgul5 V3 (5" alternate)](#iflight-nazgul5-v3)
6. [T-Motor FT5 MKII V2 HD (5" alternate)](#t-motor-ft5-mkii-v2-hd)
7. [Cross-drone comparison](#cross-drone-comparison)
8. [Sim mapping notes](#sim-mapping-notes)

---

## GEPRC CineLog35 V2

**Class:** 3.5" 6S cinewhoop — sim config [`frontend/drones/cinelog35_v2.json`](../../frontend/drones/cinelog35_v2.json)

**Variant note:** Ships in three variants on the same frame/FC/motors: **Analog**
(Caddx Ratel 2 + GEPRC RAD VTX), **HD O3** (DJI O3 Air Unit), and **HD
Walksnail** (Avatar V2 + Micro Cam V2). All are 6S.

**Motor changelog:** *"May 8, 2023: CineLog35 V2 motor changed from SPEEDX2
2105.5-2150KV(6S) to SPEEDX2 2105.5-2650KV(6S)."* Oscar Liang's review unit
(early 2023) had the 2150KV motors; current spec is 2650KV.

### Summary spec table

| Item | Value | Source |
|---|---|---|
| Wheelbase | 142 mm | geprc.com product pages |
| Dry weight, Analog (TBS Nano RX) | 263.8 g (no battery) | geprc.com analog page |
| Dry weight, HD O3 (TBS Nano RX) | 285.8 g (no battery) | geprc.com HD O3 page, RDQ |
| Dry weight, Walksnail variant | NOT FOUND | — |
| Measured (Oscar, O3+GPS) | 309 g w/o battery, w/o GoPro; 365–366 g with Naked GoPro + adapter | oscarliang.com |
| AUW (derived) | ~494–512 g (285.8 g + 6S 1300 pack 208–226 g), + GoPro if fitted | derived |
| Frame | GEP-CL35 V2, 133.7 g; duct ID 95 mm; top 2 mm / bottom 1.5 mm / arm 3.5 mm; FC mount 25.5×25.5; motor mount 12×12 | geprc.com frame page |
| Overall L×W×H | NOT FOUND officially. V1 frame reference: 203×203×42 mm incl. prop guards | GetFPV/FPV24 V1 listings |
| Motors | GEPRC SPEEDX2 2105.5-2650KV (6S) ×4 (pre-May 2023: 2150KV) | geprc.com |
| Props | HQProp DT90MMX3 ("Duct-T90"), 90 mm (3.5"), pitch 3", 3-blade, 2.35 g, PC | geprc.com / hqprop.com |
| FC/ESC | GEP-F722-45A AIO V2 (STM32F722RET6, ICM-42688-P, AT7456E OSD), 8-bit 45A 4-in-1 | geprc.com |
| Betaflight | Target `GEPRC_F722_AIO` (STM32F7X2), BF 4.4.2, DSHOT300 bidir, motor_poles 14 | GEPRC CLI dump |
| Battery | 6S LiPo 1050–1300 mAh, XT60. Tattu R-Line 6S 1300: 95C=226 g, V3 120C=208 g, V6 160C=203 g | geprc.com / genstattu.com |
| Flight time | 5:00–8:30 claimed; ~6 min with GoPro Hero 11 + 6S 1300 measured | geprc.com / oscarliang.com |
| Camera (Analog) | Caddx Ratel 2: 1/1.8" Starlight CMOS, 2.1 mm lens, FOV 165° (axis unspecified), 1200TVL, 5.9 g | caddxfpv.com / GetFPV |
| Camera/VTX (O3) | DJI O3 Air Unit: 1/1.7" sensor, FOV 155° diagonal, f/2.8, 2.34 mm focal, 36.4 g | dji.com specs |
| Camera/VTX (Walksnail) | Avatar HD Micro Cam V2 (gyro, Gyroflow) + Avatar V2 VTX (32 GB) | RDQ |
| VTX (Analog) | GEPRC RAD MINI 1W 5.8G, 4.7 g net | geprc.com |
| RX | GEPRC ELRS Nano 2.4G 0.6 g (PA100 0.7 g, DUAL 1.1 g); TBS Nano option | geprc.com |

### Motor — GEPRC SPEEDX2 2105.5 2650KV

- Stator: 21 mm × 5.5 mm; **12N14P**; N52H arc magnets
- KV options: 2450 / 2650 / 3450 (CineLog35 V2 current spec: **2650KV**)
- Weight: **21.0 g** (with 3 cm wire); leads 22AWG × 150 mm
- Dimensions: Ø25.65 × 15.7 mm; shaft Ø1.5 mm; mount 12×12 mm M2
- **Internal resistance: 2650KV = 65 mΩ; 3450KV = 48 mΩ** (official spec sheet)
- Idle current: 2650KV = 1.3 A; 3450KV = 1.8 A
- Max power/current: 2650KV = 559 W / 34.9 A; 2450KV = 507 W / 31.7 A

### Thrust tables — SPEEDX2 2105.5 2650KV (GEPRC "MOTOR DATA TABLE"; 50%/100% only)

12 V ≈ 3S, 16 V ≈ 4S, 24 V ≈ 6S. No 2650KV + 90 mm prop row exists; closest 6S
datapoints use ducted Gemfan D76 props.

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

**SPEEDX2 2105.5 3450KV** (includes Gemfan D90×3 — same 90 mm ducted class as the stock HQ DT90):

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

(Table source: GEPRC MOTOR DATA TABLE image; same table on geprc.com motor page and mepsking mirror.)

**For the sim:** the stock combo (2650KV, 6S, HQ DT90 in 95 mm duct) has no
exact published row. Best anchors: 2650KV + D76 duct prop @ 24 V → 926 g / 24.1 A
max per motor (~3.7 kg total, ~3.7:1 TWR at 500 g AUW, ~96 A burst); 90 mm prop
will load slightly heavier than D76. MiniQuadTestBench has no 2105.5 test.

### Betaflight defaults (GEPRC CLI dump, HD ELRS, BF 4.4.2)

- Board: `board_name GEPRC_F722_AIO`, `manufacturer_id GEPR`; firmware "Betaflight / STM32F7X2 (S7X2) 4.4.2"
- Motors: `motor_poles = 14`, `DSHOT300`, `dshot_bidir = ON`, `dshot_idle_value = 550`, `motor_output_limit = 100`
- PIDs (profile "6S"): Roll P38 I102 D29 FF101; Pitch P59 I160 D46 FF159; Yaw P38 I102 D0 FF101; d_min roll 29 / pitch 46; tpa_rate 60
- Rates (Betaflight): rc_rate 5/5/5, srate 62/62/62, expo 0
- Filters: gyro LPF1 250 Hz / LPF2 500 Hz; D-term LPF1 71 Hz / LPF2 142 Hz
- Battery: vbat_max 4.20 V/cell, min 3.30 V/cell, `ibata_scale = 100`
- All 12 variant dumps: https://geprc.com/downloads/cinelog35-v2/
- User manual PDF: NOT FOUND (listed as "Under Development")

### NOT FOUND — CineLog35 V2

- Official overall L×W×H for the V2 complete quad
- Walksnail variant dry weight
- Per-throttle-step (10–100%) thrust curves (GEPRC publishes 50%/100% only)
- 2650KV + DT90 (stock combo) bench data; MiniQuadTestBench coverage
- Caddx Ratel 2 FOV axis specification (165° stated without axis)

### Sources

- https://geprc.com/product/geprc-cinelog35-v2-hd-o3-fpv-drone/
- https://geprc.com/product/geprc-cinelog35-v2-analog-fpv-drone/
- https://geprc.com/downloads/cinelog35-v2/ (CLI dumps)
- https://geprc.com/product/geprc-speedx2-2105-5-2450kv-2650kv-3450kv-motor/
- https://www.mepsking.shop/geprc-speedx2-21055-motor-for-fpv-drone.html (motor spec sheet mirror)
- https://geprc.com/product/gep-cl35-v2-frame/
- https://geprc.com/product/hqprop-dt90mmx3-3-5-inch-90mm-propeller/
- https://oscarliang.com/geprc-cinelog35-v2/
- https://www.racedayquads.com/products/geprc-bnf-cinelog35-v2-hd-6s-3-5-cinewhoop-w-dji-o3-air-unit-o3-camera-choose-your-version-gps

---

## BetaFPV Air65 / Meteor65 Pro

**Class:** 65 mm 1S whoop — sim config [`frontend/drones/air65.json`](../../frontend/drones/air65.json)

The Air65 has the most complete published spec set, including full factory motor
thrust tables and an official factory Betaflight CLI dump. Meteor65 Pro key
numbers are included at the end.

### Summary spec table — Air65 (Racing / Freestyle / Champion variants)

| Item | Value | Source |
|---|---|---|
| Dry weight (no battery) | **17.3 g** (Racing & Freestyle), 17.4 g ±0.15 g (Champion); Oscar Liang measured 17.25 g | betafpv.com, oscarliang.com |
| Battery weight | LAVA 1S 300 mAh 75C = **8.3 g**; LAVA 1S 260 mAh 80C = **7.11 g** | betafpv.com |
| AUW (derived) | **25.6 g** w/ 300 mAh; **24.4 g** w/ 260 mAh | derived |
| Wheelbase | **65 mm** (motor-to-motor diagonal) | betafpv.com |
| Overall L×W×H | NOT FOUND. Derivable: ~81×81 mm footprint from wheelbase + 34.9 mm duct OD | frame page |
| Frame | Air65 frame, PP plastic, **2.67 g**, duct OD 34.9 mm × 14.5 mm tall, FC mount 26×26 mm, fits 31 mm props | betafpv.com Air65 frame |
| Motors | Racing: **0702SE II 27000KV** (1.47 g); Freestyle: **0702SE II 23000KV** (1.45 g); Champion: **0702 II 30000KV** (1.55 g, ball bearings) | betafpv.com 0702 II motors |
| Props | Racing/Champion: **Gemfan 1219S 3-blade**, 31 mm, **0.18 g/prop**; Freestyle: **HQ Ultralight 31 mm 3-blade**, **0.16 g/prop** | Gemfan, HQProp |
| FC/ESC | **Air Brushless Flight Controller (5IN1)**: STM32G473CEU6 @168 MHz, ICM42688P gyro, 4-in-1 **5A continuous ESC** (BB51, Bluejay 96 kHz), 16 MB blackbox, **3.6 g** | betafpv.com Air FC |
| Firmware | Betaflight **4.5.0**, target **BETAFPVG473**; ESC fw `A_X_5_96KHz_V0.19.hex` (Bluejay BB51) | betafpv.com Air FC, support article |
| Camera | **C03**: 1/3" CMOS, 1200TVL, 2.1 mm (M7) lens, **FOV 160°** (axis not specified), 4:3, **1.45 g** | betafpv.com C03 |
| VTX | Onboard 5.8 GHz, **25/100/200/400 mW + PIT** (integrated in FC, included in 3.6 g) | betafpv.com Air FC |
| RX | Onboard **Serial ELRS 2.4 GHz** (integrated in FC) | betafpv.com Air FC |
| Battery | **LAVA 1S 260/300 mAh LiHV (3.8 V)**, **BT2.0** connector (9 A cont / 15 A burst) | betafpv.com Air65 |
| Flight time | ~4 min (260 mAh, 4.35→3.3 V); TWR: Racing 5.82:1, Freestyle 5.26:1, Champion 6.4:1 | betafpv.com Air65 |
| Hover throttle | ~30% (Racing), ~35% (Freestyle) | oscarliang.com |

### Thrust tables — factory "Load Performance" data (BetaFPV; per single motor @ 4.0 V)

#### 0702SE II 23000KV + GF 1219S-3P (Air65 Freestyle)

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

#### 0702SE II 27000KV + GF 1219S-3P (Air65 Racing)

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

#### 0702 II 30000KV + GF 1219S-3P (Air65 Champion)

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

4-motor max thrust at 4 V: Racing ≈ 141.6 g vs 25.6 g AUW ("test samples only").

#### 0802SE 19500KV + GF 35mm-3B (Meteor65 Pro combo) @ 4 V

| Current (A) | Input (W) | Thrust (g) | Eff (g/W) |
|---|---|---|---|
| 0.5 | 2.00 | 4.1 | 2.05 |
| 1.0 | 4.00 | 8.8 | 2.20 |
| 1.5 | 6.00 | 14.0 | 2.33 |
| 2.0 | 8.00 | 18.5 | 2.31 |
| 2.5 | 10.00 | 23.0 | 2.30 |
| 3.0 | 12.00 | 26.3 | 2.19 |
| 3.4 (max) | 13.60 | 30.6 | 2.25 |

Same motor, other props (max): 0802SE 19500KV + GF31mm-3B: 3.1 A / 12.40 W / 24.6 g; GF40mm-2B: 3.7 A / 14.80 W / 33.5 g.
0802SE 23000KV + GF35mm-3B: 3.7 A / 14.80 W / 32.6 g.

#### 0802SE 19500KV + GF T1219-3 @ 4.2 V (independent bench — MicroFPVLab; Wayback Machine)

| ESC (µs) | Thrust (gf) | Current (A) | Voltage (V) | Power (W) | Eff (gf/W) |
|---|---|---|---|---|---|
| 1150 | 2.1 | 0.7 | 4.2 | 2.9 | 0.7 |
| 1300 | 5.5 | 1.2 | 4.2 | 5.0 | 1.1 |
| 1450 | 10.5 | 1.7 | 4.2 | 7.1 | 1.5 |
| 1600 | 16.6 | 2.3 | 4.2 | 9.7 | 1.7 |
| 1750 | 22.1 | 2.9 | 4.2 | 12.2 | 1.8 |

0802SE 22000KV same test: max 1750 µs → 22.9 g / 2.8 A / 11.8 W / 1.9 g/W.
MiniQuadTestBench has no 08xx whoop-class motor data.

### Motor details — 0702 II family

- Stator Ø9 mm; total length 12.75 mm (body 8.55 + shaft 4.2 mm); shaft Ø1 mm; mount 3×M1.4 on Ø6.6 mm circle; 35 mm 30AWG leads
- Weights (with connector): 23000KV 1.45 g, 27000KV 1.47 g, 30000KV 1.55 g
- **Magnet poles: 12** — confirmed by factory CLI `set motor_poles = 12`
- **Internal resistance: NOT FOUND**

### Betaflight CLI — Air65 Racing (official, BF 4.5.0)

From support.betafpv.com article "CLI and Firmware for Air65 Racing":
- `board_name BETAFPVG473`, DSHOT300, `dshot_bidir = ON`, `motor_poles = 12`, `yaw_motors_reversed = ON`
- `vbat_max_cell_voltage = 440`, `vbat_warning_cell_voltage = 345`, `ibata_offset = -600`
- Filters: gyro LPF1 off, `dyn_notch_count = 1`, q 500, 120–500 Hz (RPM filtering via bidir dshot)
- Profile 0 (GF 1219S): P/I/D pitch 71/101/60, roll 61/87/44, yaw P/I 61/87, d_min roll/pitch 41/56, tpa_rate 60
- Profile 1 (HQ 31 mm): pitch 67/121/51, roll 61/110/41, yaw 61/110, d_min 41/51, tpa_rate 60
- Rates: factory dump leaves rateprofiles at BF 4.5 defaults
- Freestyle CLI: https://support.betafpv.com/hc/en-us/articles/32979928476953-CLI-and-Firmware-for-Air65-Freestyle

### Meteor65 Pro

- Dry weight **23.01 g** (no battery) → AUW ≈ **31.3 g** w/ 8.3 g 300 mAh; wheelbase **65 mm** (O4 HD 2025 version: 66 mm, 24.86 g)
- Motors: **0802SE 19500KV**, 1.83 g each, stator 10.5 mm OD × 13.8 mm long, brass bushings, M1.4/6.6 mm mounts
- Props: **Gemfan 35 mm 3-blade (1.0 mm shaft)**; FC: **F4 1S 5A AIO** (BMI270 gyro, BB51/Bluejay 96k); VTX: M03 25–350 mW; camera C03; battery BT2.0 300 mAh 1S 75C; flight time ~4.5 min
- Thrust: see 0802SE table above (~30.6 g/motor max @ 4 V with 35 mm prop)

### NOT FOUND — Air65 / Meteor65 Pro

- Motor internal resistance (any model)
- Overall aircraft L×W×H
- Explicit stator tooth count (only 12 magnet poles confirmed)
- RPM and throttle % columns in the 0802SE load tables (blank in originals)
- Third-party bench tests (MiniQuadTestBench has no 08xx / 07xx 1S data)

### Sources

- https://betafpv.com/products/air65-brushless-whoop-quadcopter
- https://betafpv.com/products/air65-brushless-whoop-frame
- https://betafpv.com/products/0702-ii-brushless-motors
- https://betafpv.com/products/0802se-22000kv-brushless-motors
- https://betafpv.com/products/air-brushless-flight-controller
- https://betafpv.com/products/c03-fpv-micro-camera
- https://betafpv.com/products/meteor65-pro-brushless-whoop-quadcopter-1s
- https://support.betafpv.com/hc/en-us/articles/32980449219865-CLI-and-Firmware-for-Air65-Racing
- https://oscarliang.com/betafpv-air65/
- http://web.archive.org/web/20210613170337/https://microfpvlab.com/articles/betafpv-0603-and-0802se-motors-thrust-test/

---

## iFlight Chimera7 Pro V2

**Class:** 7.5" DeadCat long-range — sim config [`frontend/drones/chimera7_pro.json`](../../frontend/drones/chimera7_pro.json)

**Note on Flywoo alternative:** The Flywoo Explorer LR 4 V2 is a 4-inch drone
(168 mm wheelbase, 1404-class motors), not a 7". Flywoo currently sells no 7"
LR model (old 7" Mr.Croc discontinued). The Chimera7 Pro V2 is a true 7.5" LR
quad with unusually complete factory data.

### Summary spec table

| Item | Value | Source |
|---|---|---|
| Wheelbase | 327 mm (±2 mm) | iFlight shop |
| Overall dimensions | 270 × 199 × 34 ±2 mm (L×W×H) | iFlight shop |
| Dry weight (analog, BLITZ Whoop 1.6W VTX) | 705 g | shop.iflight.com |
| Dry weight (O4 Pro HD) | 725 ±5 g | shop.iflight.com / Pyrodrone |
| AUW (with 6S 8000 mAh Li-Ion) | ≈1621 ±5 g | shop.iflight.com |
| Battery weight (Fullsend 6S 8000 mAh Li-Ion) | 840 ±10 g (17.5C discharge figure suspect — realistic max ~70 A for 2P 21700 cells) | shop / retailer |
| Motors | iFlight XING2 2809 1250KV, 12N14P, 60.7 g w/ wire, **65.46 mΩ interphase** | shop + test PNG |
| Props | HQProp 7.5×3.7×3 (3-blade PC, 9.4 g) or HQ 7.5×3×3 | iFlight shop / HQProp |
| FC | BLITZ F722 (target `IFLIGHT_BLITZ_F722`) | shop / EmuFlight issue #765 |
| ESC | BLITZ E55 4-in-1, 2–6S, 55 A | shop |
| Camera (analog) | RaceCam R1 Mini 1200TVL, 2.5 mm lens | Pyrodrone |
| Camera (HD) | DJI O4 Air Unit Pro, 1/1.3" sensor, 155° FOV, 1080p/100fps | shop |
| VTX (analog) | BLITZ Whoop 1.6W (16.5 g) or 2.5W (32 g); 25/400/800/1600 mW | shop |
| GPS | iFlight M10-chipset module, GPS+SBAS+Galileo+QZSS+GLONASS | shop / retailers |
| Battery (recommended) | 6S LiPo 3300 mAh min; Li-Ion 4000–8000 mAh (21700, XT60) for LR | shop |
| Performance | ~30 min max hover (6S 8000 no load); 140 km/h max; up to 18 km claimed | shop |
| Frame | 175 g (no TPU), 6 mm arms, 3 mm bottom / 2 mm top / 3 mm upper / 3 mm camera plates | ProgressiveRC |

### Thrust tables — XING2 2809 1250KV (iFlight factory datasheet; 6S/24 V)

Motor dimension drawing in the same PNG: φ35.33 mm bell, 21.7 ±0.2 mm body, 19×19 M3 mount.

**Prop HQ 8×4×3** (motor temp 77°C):

| Throttle | Voltage (V) | Current (A) | Pull (g) | Power (W) | Eff (g/W) |
|---|---|---|---|---|---|
| 50% | 23.88 | 9.26 | 994 | 221.1 | 4.50 |
| 60% | 23.78 | 15.62 | 1409 | 371.4 | 3.79 |
| 70% | 23.71 | 21.45 | 1726 | 508.6 | 3.39 |
| 80% | 23.58 | 29.85 | 2158 | 703.9 | 3.07 |
| 90% | 23.44 | 39.27 | 2564 | 920.5 | 2.79 |
| 100% | 23.30 | 49.23 | 2933 | 1147.1 | 2.56 |

**Prop Gemfan GF 7040** (motor temp 69°C — closest published match to the stock 7.5" prop):

| Throttle | Voltage (V) | Current (A) | Pull (g) | Power (W) | Eff (g/W) |
|---|---|---|---|---|---|
| 50% | 23.94 | 5.00 | 579 | 119.7 | 4.83 |
| 60% | 23.89 | 7.77 | 794 | 185.63 | 4.28 |
| 70% | 23.84 | 11.78 | 1094 | 280.84 | 3.90 |
| 80% | 23.76 | 17.10 | 1432 | 406.3 | 3.52 |
| 90% | 23.67 | 23.22 | 1722 | 549.62 | 3.13 |
| 100% | 23.59 | 30.36 | 2092 | 715.28 | 2.92 |

Stock HQ 7.5×3.7×3 sits between these two curves (~2300–2500 g/motor static at
100% is a reasonable interpolation). **No factory table for the exact 7.5×3.7×3
prop — NOT FOUND.** MiniQuadTestBench has no 2809 entry.

Hover sanity check: AUW 1621 g ÷ 4 motors ≈ 405 g/motor ≈ ~45% throttle on the
GF7040 curve, ~5 A/motor — consistent with the claimed ~30 min on 8 Ah.

### Motor details — XING2 2809 1250KV

- 1250KV, 12N14P, 14 magnet poles
- **Interphase resistance: 65.46 mΩ**
- Peak 50 A / 1145 W @ 24 V
- 5 mm Ti shaft, NSK 11×5×5 bearings, N52H curved magnets
- 60.7 g incl. 260 mm 18AWG leads

### Factory CLI / PIDs

iFlight publishes factory BF dumps and wiring diagrams at Google Drive
`1r3MNTBNYSzGeRXQg45j4IJVoW1Xjk7Y0` (linked from
https://iflightrc.freshdesk.com/support/solutions/articles/48001148115-firmware-wiring-factory-dumps).
Exact default PID values: NOT FOUND in text sources — retrieve the per-model
`.txt` from that Drive.

### NOT FOUND — Chimera7 Pro V2

- Frame dimension drawing (only L×W×H numbers published)
- 4S thrust data (iFlight tests at 24 V only)
- Exact 7.5×3.7×3 thrust table
- Analog camera sensor size/FOV beyond "1200TVL, 2.5 mm"
- Per-component GPS/RX weights; ESC burst rating

### Sources

- https://shop.iflight.com/Chimera7-Pro-V2-6S-Pro1947 (analog BNF specs)
- https://shop.iflight.com/Chimera7-Pro-V2-6S-O4-HD-Pro2259 (O4 HD specs, AUW)
- https://shop.iflight.com/XING2-2809-FPV-Motor-Unibell-Pro1673 (motor specs)
- https://shop.iflight.com/image/catalog/TEST%20REPORT/XING2-2809-1250KV.png (thrust datasheet)
- https://shop.iflight.com/quad-parts-cat20/Fullsend-6S-8000mAh-Li-Ion-Battery-Pro1914 (battery)
- https://pyrodrone.com/products/iflight-chimera-7-pro-v2-o4-6s-hd-long-range-bnf-w-dji-o4-air-unit-pro-choose-receiver
- https://www.progressiverc.com/products/iflight-chimera-pro-v2-quad-frame (frame kit)
- https://github.com/emuflight/EmuFlight/issues/765 (BLITZ F722 target)
- https://iflightrc.freshdesk.com/support/solutions/articles/48001148115-firmware-wiring-factory-dumps (factory CLI dumps)

---

## Flywoo NIN 2806.5

**Motor class:** 7" / freestyle LR, used in Flywoo Mr.Croc HD and related builds.

**Note: Flywoo's NIN 2806.5 V2 is discontinued.** The old product page
(`https://flywoo.net/products/nin-2806-5-v2-cinematic-fpv-motor-gold`) now
redirects to the homepage, and its datasheet images were deleted from Flywoo's
CDN and were never archived. **Full manufacturer thrust table: NOT FOUND.**

KV options: **1350KV** and 1750KV. Only published max point (1350KV): **2549 g
thrust with 7×5.6 prop, 33.9 A, 814 W @ 24 V (6S)** — republished on
brushlessmotorsparade.com.

GetFPV listing specs only: 28 mm / 6.5 mm stator, M5 shaft, 46 g, 3–6S.

### PROXY — T-Motor F90 2806.5 1300KV (same stator class, near-identical KV)

Clearly labeled proxy for the NIN 2806.5. Official T-Motor test with **HQ
7040×3 prop @ 6S** (same 7×4×3 class as the intended Flywoo prop).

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

**Flywoo Explorer LR 4 V2 (runner-up, for reference):** 168 mm wheelbase,
~163 g dry / ~242 g AUW with 4S 650 mAh LiPo, NIN 1404 V2 2750KV motors,
Gemfan 4024 2-blade props, GOKU F411 FC + 13 A BLHeli_S 4-in-1 (16×16),
~28 min cruise on 4S 18650 Li-Ion. (Source: Oscar Liang review; flywoo.net
blocked direct fetches with HTTP 403.)

### NOT FOUND — NIN 2806.5

- Full Flywoo NIN 2806.5 V2 thrust table (deleted from CDN, never archived)
- Flywoo NIN 1404 V2 2750KV bench table (data at Tyto/RCbenchmark is
  JS-rendered, not extractable)
- Motor internal resistance (Flywoo does not publish it)

### Sources

- https://www.getfpv.com/flywoo-nin-2806-5-v2-1350kv-1750kv-fpv-motor.html (specs only)
- https://brushlessmotorsparade.com/brushless-motor/flywoo-nin-28065-v2-for-mrcroc-hd-freestyle-long-range-rc-drone-1350kv (max point)
- https://www.ligpower.com/product/f90-fpv-motor.html (T-Motor F90 proxy table)
- https://tmotorhobby.com/goods-1057-T-Motor+F90+28065+Long+Range+Motor+-+1300KV1500KV1950KV.html
- https://flywoo.net/products/nin-1404-v2-ultralight-fpv-motor (NIN 1404 V2)
- https://database.tytorobotics.com/motors/447/flywoo-nin-1404-v2-2750kv (lead; data not extractable)
- https://oscarliang.com/flywoo-explorer-lr/ (Explorer LR 4 V2 runner-up data)

---

## iFlight Nazgul5 V3

**Class:** 5" 6S freestyle — sim config [`frontend/drones/nazgul5_v3.json`](../../frontend/drones/nazgul5_v3.json)

**Note:** iFlight has delisted the Nazgul5 V3 product page (404s); all official
numbers below come from the Wayback Machine capture of 2024-11-29. The current
site serves a corrupted test-report image (whoop motor table) — only the 2022
archived JPGs are correct. Recommend modeling the **6S Analog** variant.

### Summary spec table

| Item | Value | Source |
|---|---|---|
| Dry weight (BNF, no battery) | **427 g** | iFlight product page (archived) |
| AUW | **~652 g** with 6S 1400 mAh | iFlight product page (archived) |
| Battery weight (Fullsend 6S 1400 mAh 150C) | **225 ±2 g** (40.5×38.5×80 mm, XT60H) | iflight-rc.eu |
| Wheelbase | **245 ±2 mm**, True-X | iFlight product page (archived) |
| Dimensions L×W×H | **173 × 173 × 34 ±2 mm** | iFlight product page (archived) |
| Motors | XING-E Pro 2207 **1800KV** (6S), 33.8 g each | iFlight motor page |
| Props | Nazgul F5 5.1×3.5×3, **3.9 g/prop** | shop.iflight.com prop page |
| FC / ESC | BLITZ F722 / BLITZ **E55S 55A** 4-in-1 (E45S before 2023-10-17) | iFlight changelog (archived) |
| VTX | BLITZ Whoop 1.6W (PIT/25/400/800/1600 mW), **18.9 g** excl. antenna | iFlight product page (archived) |
| Camera | RaceCam R1, 1/1.8" starlight, 1200TVL, 2.1 mm lens, **165° horizontal FOV** | xflight-fpv.com |
| Max speed / hover time | 190 km/h / ~7.5 min (6S 1400) | iFlight product page (archived) |
| HD (DJI O3) AUW | ~620 g, 130 km/h, ~8 min hover; dry weight NOT FOUND | RDQ / FPV24 |

### Thrust tables — XING-E Pro X2207 1800KV @ 24 V (6S)

RPM column blank in factory sheet.

**5050 prop** (53°C):

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 6.53 | 617 | 156.7 | 3.937 |
| 60 | 10.2 | 797 | 244.8 | 3.256 |
| 70 | 14.81 | 1094 | 355.4 | 3.078 |
| 80 | 20.62 | 1286 | 494.9 | 2.599 |
| 90 | 26.62 | 1422 | 638.9 | 2.226 |
| 100 | 33.28 | 1613 | 798.7 | 2.019 |

**5.1×3.1×3 prop** (47°C) — closest to the stock Nazgul F5 5.1" tri-blade:

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 6.0 | 593 | 144.0 | 4.118 |
| 60 | 9.2 | 767 | 220.8 | 3.474 |
| 70 | 13.33 | 1069 | 319.9 | 3.341 |
| 80 | 18.55 | 1262 | 445.2 | 2.835 |
| 90 | 23.88 | 1405 | 573.1 | 2.451 |
| 100 | 29.88 | 1603 | 717.1 | 2.235 |

**5045 prop** (45°C):

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 5.6 | 602 | 134.4 | 4.479 |
| 60 | 8.2 | 773 | 196.8 | 3.928 |
| 70 | 12.27 | 1084 | 294.5 | 3.681 |
| 80 | 16.55 | 1253 | 397.2 | 3.155 |
| 90 | 21.42 | 1399 | 514.1 | 2.721 |
| 100 | 27.48 | 1598 | 659.5 | 2.423 |

**5043 prop** (49°C):

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 6.2 | 589 | 148.8 | 3.958 |
| 60 | 9.33 | 753 | 223.9 | 3.363 |
| 70 | 13.73 | 1058 | 329.5 | 3.211 |
| 80 | 18.35 | 1231 | 440.4 | 2.795 |
| 90 | 23.48 | 1372 | 563.5 | 2.435 |
| 100 | 29.95 | 1567 | 718.8 | 2.180 |

**6045 prop** (56°C):

| Thr% | A | Thrust g | W | g/W |
|---|---|---|---|---|
| 50 | 7.73 | 801 | 185.5 | 4.318 |
| 60 | 11.8 | 1005 | 283.2 | 3.549 |
| 70 | 16.68 | 1256 | 400.3 | 3.137 |
| 80 | 22.42 | 1495 | 538.1 | 2.778 |
| 90 | 29.08 | 1685 | 697.9 | 2.414 |
| 100 | 35.22 | 1899 | 845.3 | 2.247 |

### XING-E Pro X2207 2750KV @ 16 V (4S) — condensed

| Prop | 100% A | 100% Thrust g | 100% W | 100% g/W |
|---|---|---|---|---|
| 5050 | 47.77 | 1592 | 764.3 | 2.083 |
| 5.1×3.1×3 | 43.23 | 1522 | 691.7 | 2.200 |
| 5045 | 39.97 | 1556 | 639.5 | 2.433 |
| 5043 | 42.77 | 1525 | 684.3 | 2.228 |
| 6045 | 50.03 | 1732 | 800.5 | 2.164 |

Third-party: MiniQuadTestBench has no iFlight XING tests; Chris Rosser datasets
on Patreon/YouTube — not publicly extractable.

### Motor details — XING-E Pro 2207

- **12N14P**, N52SH curved magnets, NSK 9×4×4 mm bearings, single-strand winding
- Stator **Φ22 × 7 mm**; body Φ28.5 × 19.7 mm; shaft 4 mm steel M5 output; mount 16×16 mm M3
- Weight: **33.8 g** incl. 150 mm 20AWG wires
- 1800KV: Rm **81.5 mΩ**, idle <1.2 A @10 V, 3–6S, max (180 s) **35.22 A**, **845.3 W**
- 2750KV: Rm **41 mΩ**, idle <2.2 A, 2–4S, **50.03 A**, **800.5 W**
- 2450KV: Rm **46.8 mΩ**, peak 42.63 A, 682.1 W
- Caution: RaceDayQuads 1800KV listing shows 2450KV electrical column — use iFlight's numbers

### Props — Nazgul F5

- Model **Nazgul F5 (5135)**: 5.1" dia, 3.5" pitch, 3 blades, PC, **3.9 g/prop**, 5 mm bore
- Note: Nazgul **R5** (5136) = 5.1×3.6×3 is the racing variant; "5.1×3.6×3" belongs to R5

### Battery

- Recommended: **6S 1400 mAh** (iFlight spec page AUW reference)
- iFlight Fullsend 6S 1400 mAh 150C, 22.2 V, **XT60H**, **225 ±2 g**, 40.5×38.5×80 mm

### FC / ESC / Firmware

- Stack: **BLITZ F722 FC + BLITZ E55S 55A 4-in-1 ESC**; pre-2023-10-17 = E45S 45A
- Betaflight target: **IFLIGHT_BLITZ_F722**
- Factory CLI dumps: Google Drive `1r3MNTBNYSzGeRXQg45j4IJVoW1Xjk7Y0` (exact PID values NOT FOUND in text sources)

### Cross-check — Nazgul Evoque F5 (Oscar Liang, measured)

Dry **421 g** (no battery/GoPro); **780 g** with 6S 1100 mAh + GoPro 7. Same XING-E
Pro 2207 (4S 2750KV / 6S 1800KV). Arms 6 mm, bottom 2.5+3 mm, top 2 mm.

### NOT FOUND — Nazgul5 V3

- HD variant dry weight
- ELRS RX weight
- Exact PIDs from factory CLI dump

### Sources

- https://web.archive.org/web/20241129032117/https://shop.iflight.com/Nazgul5-Analog-V3-6S-BNF-Pro1966 (official archived specs)
- https://shop.iflight.com/xing-e-pro-2207-2-6s-fpv-nextgen-motor-pro874 (motor page, live)
- Factory thrust tables (archived): 1800KV: `https://web.archive.org/web/20220925201451id_/https://shop.iflight-rc.com/image/catalog/product/XING-E-Pro-2207/1800KV.jpg`
- https://shop.iflight.com/nazgul-5140-tri-blades-cw-ccw-propellers-3sets-6-pairs-pro964 (props)
- https://iflight-rc.eu/en-ch/products/fullsend-6s-1400mah-150c-battery (battery)
- https://www.racedayquads.com/products/iflight-bnf-nazgul5-v3-6s-5-freestyle-analog-quad-choose-receiver
- https://xflight-fpv.com/product/iflight-racecam-r1-1200tvl/ (camera FOV)
- https://oscarliang.com/iflight-nazgul-evoque-f5/

---

## T-Motor FT5 MKII V2 HD

**Class:** 5" 6S freestyle — sim config [`frontend/drones/ft5_mkii.json`](../../frontend/drones/ft5_mkii.json)

T-Motor publishes a complete factory bench test report for the exact stock motor
(Velox V2306 V2) — throttle 50–100% in 5% steps with thrust/voltage/current/RPM/
power/efficiency/temperature for 4 props at both stock cell counts — plus full
motor electrical specs and a dimensioned drawing.

**Selection rationale (rejected alternatives):**
- Axisflying Manta5 / KOLAS 5" — no manufacturer bench thrust tables for the AF227 motors
- Emax Hawk Pro — good drone-level specs but Pulsar 2306 has no published thrust table
- Emax Hawk Apex 5" — same Emax thrust-table gap

### Summary spec table

| Item | Value | Source |
|---|---|---|
| Dry weight (incl. DJI Air Unit, w/o battery) | **424 g** | GetFPV 6S & 4S; T-Motor official spec image |
| AUW | **700 g with 4S battery / 720 g with 6S battery** | T-Motor V2306 V2 page |
| Battery weight (implied allowance) | ~296 g (6S), ~276 g (4S) — derived; NOT FOUND as explicit figure | derived |
| Wheelbase | **232 mm** | GetFPV MKII V2 listings |
| Body size L×W×H | **233 × 225 × 67 mm** | GetFPV + T-Motor official spec image |
| Arm thickness | MKII: NOT FOUND; original FT5 frame: **5 mm** | GetFPV FT5 frame |
| Versions | 6S (V2306 V2 1950KV) / 4S (V2306 V2 2400KV) | GetFPV 6S + 4S listings |
| Motors | T-Motor **Velox V2306 V2** (see below) | t-hobby.com |
| Stock prop | **T-Motor Blackbird T4943** — 4.9×4.3×3 (tri-blade), PC, **3.59 g/prop** | GetFPV T4943 |
| FC | T-Motor **Pacer F7 single-sided** (30.5×30.5, 3-6S, 6 UARTs, BF OSD) | GetFPV / Pacer F7 page |
| ESC | T-Motor **Pacer P50A 4-in-1**, 50 A, BLHeli_32, 3-6S | GetFPV / P50A page |
| Betaflight target | **TMPACERF7** | GitHub issue #10581 |
| Factory BF CLI dump | NOT FOUND — no published diff/dump | — |
| Camera (HD) | DJI FPV Air Unit: 1/3.2" CMOS, 4 MP, **150° diagonal / 122° horizontal / 93° vertical FOV** | DJI specs / FirstQuadcopter |
| VTX / Camera | **DJI FPV Air Unit**, 5.725–5.850 GHz, 21–28 ms latency; weight **45.8 g** (unit + camera) | retailer spec sheets |
| RX | PNP — no receiver | GetFPV |
| Battery (manufacturer) | 4S 1550 mAh 120C / 6S 1300 mAh 120C | T-Motor V2306 V2 page |

### Motor — T-Motor Velox V2306 V2

| Spec | KV1950 (6S) | KV2400 (4S) |
|---|---|---|
| Configuration | 12N14P | 12N14P |
| Stator | 2306 class; motor Ø27.9 × 30.3 mm | same |
| Internal resistance | **64 mΩ** | **49 mΩ** |
| Shaft | 4 mm | 4 mm |
| Lead | 20AWG 150 mm | 20AWG 150 mm |
| Weight | **32 g incl. cable / 28.2 g excl.** | 32 g / 28.2 g |
| Rated voltage | 5–6S LiPo | 4S LiPo |
| Idle current (10V) | 1.35 A | 1.85 A |
| Max power (60 s) | 850 W | 494 W |
| Peak current (60 s) | 38.1 A | 34.1 A |
| Mount | 16×16 mm, 4×M3 | same |

Official drawing + spec image: https://img.staticdj.com/9f3891504cc38917be70d987b821aa0d.jpeg

### Thrust tables — Velox V2306 V2 (T-Motor official; 5% steps; 4 props)

Note: stock T4943 prop is NOT in the manufacturer report (NOT FOUND); closest is T-Motor's
recommended T5143S. MiniQuadTestBench has no entry for the V2306 V2.

#### KV1950 @ 6S — T5143S (89°C; ambient 25°C)

| Throttle | Thrust (g) | V | A | RPM | W | g/W |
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

#### KV1950 @ 6S — T5146 (93°C)

| Throttle | Thrust (g) | V | A | RPM | W | g/W |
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

#### KV1950 @ 6S — T5147 (98°C)

| Throttle | Thrust (g) | V | A | RPM | W | g/W |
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

#### KV1950 @ 6S — T5150 (101°C)

| Throttle | Thrust (g) | V | A | RPM | W | g/W |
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

#### KV2400 @ 4S — T5143S (full) + other props at 100% only

T5143S full table (ambient 19°C):

| Throttle | Thrust (g) | V | A | RPM | W | g/W |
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

100% only, other props @ 4S: T5146 — 1205.47 g, 14.60 V, 32.64 A, 24941 RPM, 476.72 W, 2.53 g/W (98°C); T5147 — 1221.31 g, 14.51 V, 34.10 A, 24526 RPM, 494.95 W, 2.47 g/W (101°C); T5150 — 1242.15 g, 14.55 V, 33.55 A, 24623 RPM, 488.04 W, 2.55 g/W (102°C).

Third-party corroboration (DroneHiTech, F60 Pro IV — original FT5 V1 motor): 4S 2550KV + HQ5×4: 1436 g @ 45.64 A / 728 W; 6S 1750KV + HQ5×4: 1650 g @ 35.36 A / 869 W.

### NOT FOUND — FT5 MKII V2

- Battery connector type (sold PNP without battery; not in specs)
- Specific battery weight (implied allowance only)
- Arm thickness for MKII (V1 frame = 5 mm)
- Frame dimension drawing
- Stock T4943 prop thrust table (only T5143S and above published)
- Factory Betaflight CLI dump / default PIDs
- DJI Air Unit lens focal length/aperture

### Sources

- https://www.getfpv.com/t-motor-ft5-mkii-v2-hd-5-6s-fpv-freestyle-drone-w-dji-air-unit-pnp.html
- https://www.getfpv.com/t-motor-ft5-mkii-v2-hd-5-4s-fpv-freestyle-drone-w-dji-air-unit-pnp.html
- https://www.t-hobby.com/products/v2306-v2 (V2306 V2 specs, drawing, thrust report)
- T-Motor thrust report images: https://img.staticdj.com/8d747a89940f78c9507ded596ef5c25b.jpeg · https://img.staticdj.com/d58ef1e562fe52ee74570f1f49022a10.jpeg · https://img.staticdj.com/d72063faa108f336e5b05cbc57a94fda.jpeg · https://img.staticdj.com/3b07b82b97ea201553b3c9328b676773.jpeg
- https://tmotorhobby.com/goods-1132-FT5+MKII+POLAR+FREESTYLE+RTF+Drone+DJI+Digital+HD.html (424 g spec image)
- https://www.getfpv.com/t-motor-blackbird-t4943-propeller-set-of-4.html (prop, 3.59 g)
- https://www.getfpv.com/t-motor-pacer-f7-usb-c-flight-controller.html (Pacer F7)
- https://github.com/betaflight/betaflight/issues/10581 (TMPACERF7 target)
- https://dronehitech.com/t-motor-f60-pro-iv-review-and-thrust-test/ (third-party corroboration)
- https://www.dji.com/fpv/specs (Air Unit camera FOV)

---

## Cross-drone comparison

| | Air65 (BetaFPV) | CineLog35 V2 (GEPRC) | FT5 MKII V2 (T-Motor) | Chimera7 Pro V2 (iFlight) | Nazgul5 V3 (iFlight) |
|---|---|---|---|---|---|
| Class | 65 mm 1S whoop | 3.5" 6S cinewhoop | 5" 6S freestyle | 7.5" 6S long-range | 5" 6S freestyle |
| Dry weight | 17.3 g | 285.8 g (O3) | 424 g | 705–725 g | 427 g |
| AUW | 24.4–25.6 g | ~494–512 g | 720 g (6S) | ~1621 g (8 Ah Li-Ion) | ~652 g |
| Wheelbase | 65 mm | 142 mm | 232 mm | 327 mm | 245 mm |
| Motor | 0702 II 23k–30k KV | SPEEDX2 2105.5 2650KV | Velox V2306 V2 1950KV | XING2 2809 1250KV | XING-E Pro 2207 1800KV |
| Poles | 12 (factory CLI) | 12N14P (motor_poles 14) | 12N14P | 12N14P | 12N14P |
| Prop | 31 mm 3-blade | DT90MMX3 90 mm 3-blade | 4.9×4.3×3 (T4943) | HQ 7.5×3.7×3 | Nazgul F5 5.1×3.5×3 |
| Battery | 1S 260–300 mAh LiHV | 6S 1050–1300 mAh | 6S ~1300 mAh | 6S 4–8 Ah Li-Ion | 6S 1400 mAh 150C |
| Camera FOV | 160° (axis unspec.) | 165° analog / 155° O3 diag | 150° diagonal (DJI) | 155° diagonal (O4) | 165° horizontal (R1) |
| Thrust bench data | Full factory, 10% steps | Factory 50%/100% only | Full factory, 5% steps, 4S+6S | XING2 2809 datasheet | XING-E 2207 full table |

---

## Sim mapping notes

- `frame.wheelbase_m` ← wheelbase; `arm_length_m` = wheelbase / 2
- `total_mass_g` ← AUW (sim flies the whole pack); per-component masses are
  listed above for future moment-of-inertia work
- `motors[].kv`, `weight_g` direct
- `motors[].resistance_ohm`: published for XING2 2809 (65.46 mΩ interphase)
  and XING-E Pro 2207 1800KV (81.5 mΩ); for Air65 0702 motors and CineLog35
  SPEEDX2 fit from the thrust tables' current columns
- `motors[].max_thrust` ← 100%-throttle grams from each thrust table
- `props` ← diameter / pitch / blades direct; pole counts feed `motor_poles`
  (audio eRPM + blackbox header)
- Camera FOV: sim `fov_deg` is diagonal; the RaceCam R1's "165° horizontal"
  needs converting (~170° diagonal at 4:3) or use 160° as conservative diagonal
- BF PID/rate mappings follow [`docs/dev/betaflight-alignment.md`](../dev/betaflight-alignment.md)

---

*Research completed 2026-06-11. Data transcribed from manufacturer datasheet images;
every thrust-table row passes internal arithmetic check (V×A = W, g/W × W = g).
Voltages: BetaFPV at fixed 4.0 V; MicroFPVLab at 4.2 V; GEPRC at 12/16/24 V;
iFlight at 24 V; T-Motor under sag (24.24→23.48 V).*
