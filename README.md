# Joy2 Instrument

Joy-Con 2を振って演奏する実験的なメロディ生成楽器。決められたジェスチャーを分類して曲を再生するのではなく、連続的な動きによって内部の音楽状態を操作することを目指します。

## Quick start (macOS / Chrome)

1. 既存のJoy-Con接続デモを閉じる（同時接続を避ける）。
2. ターミナルでリポジトリを取得し、静的サーバーを起動する。

   ```sh
   git clone https://github.com/iharuto/joy2instrument.git
   cd joy2instrument
   python3 -m http.server 8000
   ```

3. **Google Chrome** で http://localhost:8000/ を開く（SafariではWeb Bluetoothが使えません）。
4. 「音声を有効化」を押し、左のカードから左Joy-Con 2、右のカードから右Joy-Con 2をそれぞれ選択（どちらからでも接続可能）。コントローラーの側面のSYNCボタンを長押しし、デバイスを選ぶ。
5. 各コントローラーの最初のIMU受信後、約1秒静止する。動いた場合は各カードの「再校正」でやり直せます。
6. ゆっくり振り、画面の角速度・加速度・音域・エネルギーを観察する。混合軸が使いにくい場合は方向軸 X/Y/Z を試す。

依存パッケージやSwitch本体でのソフト実行は不要。Chrome/EdgeのWeb Bluetooth対応環境とBluetooth許可が必要です。公開する場合は、GitHub PagesのSettings→Pagesで main ブランチの / (root) を選ぶとHTTPSの静的アプリとしてホストできます（この設定は自動変更していません）。

ハードウェアなしでもデモを開始してパッドをドラッグできます。音声を有効化してください。

## Page 2 — きらきら星・方向で演奏 (v0.5)

1. 音声を有効化し、左右のJoy-Conを接続。**2 · きらきら星**を開く（接続は維持）。
2. 使いたい手の「真右を登録」を押し、同じ持ち方で、一度静止してから自分の右方向に短く振る。
3. 手を戻して静止する。「真上を登録」を押し、真上に短く振る。左右それぞれ2方向を登録する。片手だけでも演奏できる。
4. 右手・左手どちらでも、真下から真右を通って真上までの180°の方向 を振って発音する。姿勢を傾けて保持するのではない。

| Direction | Degree |
|---|---|
| −90°（真下） | ド |
| −60° | レ |
| −30° | ミ |
| 0°（真右） | ファ |
| +30° | ソ |
| +60° | ラ |
| +90°（真上） | シ |

左半平面（真左・左上・左下）は発音しない。真下・真上の境界は含む。同じ手の一振りは一音、静止してから次を振る。各手のダイヤルで測定角（最後の振り）と次の目標を確認できる。感度の数値を下げると小さい振りでも反応しやすい。

- **きらきら星**: 正解なら譜面が進み、誤った方向では実際の音が鳴るが譜面は進まない。
- **自由練習**: 採点せず、好きな方向へ振る。
- **音高補助**: 有効な方向への振りで譜面の次の音を発音する。
- PCの音確認用に音名ボタン・数字キー1〜7を用意。テンポは音の長さの目安で、自動発音はしない。

### Direction estimator

Each hand gets an independent detector and two reference vectors. Over the first ~65 ms of a stroke, coherent signed impulse vectors combine gravity-subtracted acceleration (g) and angular velocity (0.18 × rad/s). The two calibrated normalized reference vectors define a 2D (possibly oblique) basis. Solve least squares coefficients x,y in that basis and use atan2(y,x) to quantize into seven directions at 30° intervals over −90° to +90°. Leftward or poorly explained vectors are rejected, rather than clamped to C. Quiet re-arming suppresses repeated attacks; each hand can trigger an independent note. No physical position tracking is claimed. Similar hand grip and swing style to calibration work best; real hardware latency, classification accuracy, and thresholds need measurement.

旋律: フランス民謡 “Ah vous dirai-je, Maman” (W. A. Mozart, K.265 theme, [Breitkopf & Härtel, 1878 edition](https://imslp.org/wiki/12_Variations_on_%27Ah%2C_vous_dirai-je_maman%27%2C_K.265%2F300e_(Mozart%2C_Wolfgang_Amadeus))). パブリックドメインの主題を装飾のない単旋律へ簡略化。現代の編曲・録音は使用しない。

## Instrument design v0.2 (自由演奏)

- Joy-Con 2 (L/R)を同時にBluetooth LE接続。手ごとの生IMUストリームを約50 Hzの共通時刻でサンプリングする。片手でも動作し、一方を切断しても他方で演奏を続けられる。絶対位置は推定しない。
- 静止時の角速度バイアスを引き、加速度の低周波成分を重力の近似として除去。
- 手ごとに運動ベクトルを符号付き drive と無符号 energy に縮約。両手をひとつの力学系に結合する: direction = clip(dL + dR, -1, 1), power = 1 - (1-pL)(1-pR)。一方が静止しても他方の入力を弱めず、逆方向の入力は方向を相殺しても運動エネルギーを残す。250ms以上古い入力は除外。
- 音高を表す連続内部状態 p とその速度 v を、減衰付きの力学系で逐次更新:
  - dv/dt = 18 drive (0.35 + energy) − 4.8 v − 0.55 p
  - dp/dt = 6 v
- p を選択スケールの度数へヒステリシス付きで量子化。運動エネルギーに依存する位相積分で発音タイミング、強弱、音の長さを更新。
- 同じ初期状態、パラメータ、入力時系列からは同じ音符イベント列を生成（乱数、既存曲、学習済み音楽モデルなし）。音高や発音時刻の量子化境界では小さな変化が離散的な差になる。
- 休止時は新しい音を発音しない。画面に運動・音符・内部状態を表示。
- 記録開始時は状態をリセットし、センサー入力と結果を保存。「再演」で同じ初期条件から再計算・再生し、音符列を照合。JSON保存で後の解析に使える。

### Buttons (either or both controllers)

| Left | Right | Action |
|---|---|---|
| Left arrow | A | Reset internal state |
| Down arrow (hold) | B (hold) | Mute |
| Up arrow | X | Raise octave |
| Right arrow | Y | Lower octave |

### Why this model?

The mapping is coupled, continuous before quantization, causal, and interpretable. Small changes in motion affect the state trajectory rather than selecting a prerecorded phrase. A reversal of a symmetric gesture approximately reverses its scale-degree contour. Increasing motion energy can shift both pitch excursion and event density. This is a testable starting hypothesis, not evidence of human learnability yet.

### Validation

```sh
npm test
```

Node.js 18+; no npm install is required. Synthetic tests check silence at rest, deterministic replay, gesture inversion, amplitude effects, button edges/muting, packet parsing, calibration and interrupted input, including a resting second hand, opposed gestures, partial disconnect, and dual-input replay. A mocked Web Bluetooth/DOM integration test exercises simultaneous connection, independent calibration, recording and one-sided disconnection. Page 2 tests cover both hands’ directional calibration and sector recognition, reversed/out-of-plane rejection, one attack per swing, re-arming after a static orientation change, all 42 melody events, phrase/rhythm assistance, and mock BLE operation of both hands. Physical swing classification accuracy, latency and browser/audio behavior remain to be tested.

### Known limitations / next experiments

- The BLE protocol is reverse-engineered and experimental. The initialization uses only fixed commands from the linked demo, never flash writes, firmware changes, or arbitrary controller commands. The gyro gain and physical axes may need calibration against real hardware/firmware.
- Two-hand fusion currently uses native sensor axes and a symmetric rule; left/right mirror transforms, more advanced mapping, haptics and MIDI output are future work.
- Actual BLE notification rate/latency depends on macOS, browser and controller. If there are no IMU readings, close the original demo, disconnect/reconnect using SYNC (wait a few seconds), and check the reported packet length. Do not repeatedly reconnect rapidly.
- A deterministic model does not guarantee generalization of perceived/played melodies. Measure motor-to-musical similarity, reproduction error, interpolation of gestures, and human prediction of unseen gestures.
- The current model is a baseline with manually chosen parameters. It has no explicit phrase model, accompaniment or chord progression generator yet. Evaluate musicality separately from repeatability.

## Source layout

- index.html / style.css / app.js — interface, calibration, trace and recording
- joycon.js — BLE transport and packet decoder
- engine.js — deterministic dynamics
- lesson.js — public-domain practice melody, calibrated right-half-plane direction mapping and stroke detection
- audio.js — realtime oscillator-based sound synthesis
- tests/ — offline engine and mocked dual-connection tests

See NOTICE.md for protocol references and third-party license.
