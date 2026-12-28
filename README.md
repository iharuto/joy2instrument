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
4. 「音声を有効化」を押し、右または左Joy-Con 2を選択。コントローラーの側面のSYNCボタンを長押しし、デバイスを選ぶ。
5. 最初のIMU受信後、約1秒静止する。動いた場合は「静止キャリブレーション」でやり直せます。
6. ゆっくり振り、画面の角速度・加速度・音域・エネルギーを観察する。混合軸が使いにくい場合は方向軸 X/Y/Z を試す。

依存パッケージやSwitch本体でのソフト実行は不要。Chrome/EdgeのWeb Bluetooth対応環境とBluetooth許可が必要です。公開する場合は、GitHub PagesのSettings→Pagesで main ブランチの / (root) を選ぶとHTTPSの静的アプリとしてホストできます（この設定は自動変更していません）。

ハードウェアなしでもデモを開始してパッドをドラッグできます。音声を有効化してください。

## Instrument design v0.1

- 3軸角速度と3軸加速度をBluetooth LEで受信。絶対位置は推定しない。
- 静止時の角速度バイアスを引き、加速度の低周波成分を重力の近似として除去。
- 運動ベクトルを方向のある drive と運動の大きさ energy に平滑化して縮約。
- 音高を表す連続内部状態 p とその速度 v を、減衰付きの力学系で逐次更新:
  - dv/dt = 18 drive (0.35 + energy) − 4.8 v − 0.55 p
  - dp/dt = 6 v
- p を選択スケールの度数へヒステリシス付きで量子化。運動エネルギーに依存する位相積分で発音タイミング、強弱、音の長さを更新。
- 同じ初期状態、パラメータ、入力時系列からは同じ音符イベント列を生成（乱数、既存曲、学習済み音楽モデルなし）。音高や発音時刻の量子化境界では小さな変化が離散的な差になる。
- 休止時は新しい音を発音しない。画面に運動・音符・内部状態を表示。
- 記録開始時は状態をリセットし、センサー入力と結果を保存。「再演」で同じ初期条件から再計算・再生し、音符列を照合。JSON保存で後の解析に使える。

### Buttons (one controller at a time)

| Right | Left | Action |
|---|---|---|
| A | Left arrow | Reset internal state |
| B (hold) | Down arrow (hold) | Mute |
| X | Up arrow | Raise octave |
| Y | Right arrow | Lower octave |

### Why this model?

The mapping is coupled, continuous before quantization, causal, and interpretable. Small changes in motion affect the state trajectory rather than selecting a prerecorded phrase. A reversal of a symmetric gesture approximately reverses its scale-degree contour. Increasing motion energy can shift both pitch excursion and event density. This is a testable starting hypothesis, not evidence of human learnability yet.

### Validation

```sh
npm test
```

Node.js 18+; no npm install is required. Synthetic tests check silence at rest, deterministic replay, gesture inversion, motion-amplitude effects, button edges/muting, packet parsing, calibration and interrupted input. Physical hardware and audio/latency tuning remain to be tested.

### Known limitations / next experiments

- The BLE protocol is reverse-engineered and experimental. The initialization uses only fixed commands from the linked demo, never flash writes, firmware changes, or arbitrary controller commands. The gyro gain and physical axes may need calibration against real hardware/firmware.
- The code supports *one* Joy-Con 2 at a time. Two-handed mappings, haptics and MIDI output are future work.
- Actual BLE notification rate/latency depends on macOS, browser and controller. If there are no IMU readings, close the original demo, disconnect/reconnect using SYNC (wait a few seconds), and check the reported packet length. Do not repeatedly reconnect rapidly.
- A deterministic model does not guarantee generalization of perceived/played melodies. Measure motor-to-musical similarity, reproduction error, interpolation of gestures, and human prediction of unseen gestures.
- The current model is a baseline with manually chosen parameters. It has no explicit phrase model, accompaniment or chord progression generator yet. Evaluate musicality separately from repeatability.

## Source layout

- index.html / style.css / app.js — interface, calibration, trace and recording
- joycon.js — BLE transport and packet decoder
- engine.js — deterministic dynamics
- audio.js — realtime oscillator-based sound synthesis
- tests/engine.test.js — offline tests

See NOTICE.md for protocol references and third-party license.
