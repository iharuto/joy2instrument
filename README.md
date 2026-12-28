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

## v0.7 — Page 2: 空間弦楽器

左Joy-Conの画面接続側から右へ平行な弦を伸ばし、右Joy-Conで弾く試験的な空中楽器。カメラ・マイク・外部センサーは使わない。ページ1の従来の発音方式を初期設定に戻した（フレーズ方式も選べる）。

1. 左右を接続し、音声を有効化。ページ2を開く。
2. 両手を同じ向きに持ち、右手を左の接続面から約12cm右に置いて静止する。「位置をリセット・校正」を押す。左←／右Aでも校正できる。
3. ハープは、右手を上下に動かし水平な仮想弦を横切る。弦ごとの音高は固定され、一度の速い動きで複数弦を弾ける。
4. バイオリンは、右手を各弦に沿って左右に動かす。弦の位置で基音、左手からの距離で音高、移動速度で音量と音色が変化する。止めると音が消える。左↓／右Bでミュート。
5. 方向が逆なら左右・上下反転を試す。弦の間隔も調整できる。Joy-Conなしでは「マウスデモ」を選びドラッグする。

### 位置入力の重要な制約

Joy-Con 2には左右間の絶対距離を測定するセンサーがない。[任天堂の仕様](https://www.nintendo.com/jp/hardware/switch2/specs/index.html)にある加速度、ジャイロ、マウスセンサーのうち、この版では加速度とジャイロだけを使う。左右それぞれの姿勢基準をジャイロで更新し、重力を除いた加速度を積分して、減衰つき速度と位置を推定。左右の推定変位の差を弦の座標に用いる。静止判定で速度をゼロにするが、位置の誤差は蓄積する。表示のcmは校正した初期距離を基準にした近似であり、実測ではない。左右を同じ向きに保持した短い動作向けであり、左手の回転に弦が完全追従するものではない。位置がずれたら校正する。物理的な精度は未検証。

## v0.6 — 自由演奏・フレーズ

音高の連続力学モデルはそのままに、発音タイミングを変更しました。以前の方向別練習は削除しています。

- **フレーズ（選択可能）**：振り始め、符号付き方向の反転、運動エネルギーの谷からの大きな上昇、または別の音高が約140 ms安定したときに発音。一定の運動・音高のままでは同じ音を連打しません。
- 音は運動の強さに応じて約0.60–1.45秒の余韻を持ち、次の音が鳴ると短いフェードで切り替わります。止まれば新規発音を停止し、余韻が消えます。
- 最短発音間隔の初期値は0.46秒。0.25–1.0秒で調整できます。間隔は発音可能になるまでの下限であり、発音の周期ではありません。
- **等間隔（初期設定）**：従来の運動エネルギー依存の位相積分による発音方式。比較のため選べます。

おすすめ：ゆっくりした振りと素早い振りを組み合わせ、途中で静止したり、方向を切り替えたりしてください。音が多ければ最短発音間隔を長くします。方向は絶対的な音高に対応するのではなく、音高の内部状態を変化させます。

## Instrument design v0.7 (自由演奏)

- Joy-Con 2 (L/R)を同時にBluetooth LE接続。手ごとの生IMUストリームを約50 Hzの共通時刻でサンプリングする。片手でも動作し、一方を切断しても他方で演奏を続けられる。自由演奏では位置を推定しない。
- 静止時の角速度バイアスを引き、加速度の低周波成分を重力の近似として除去。
- 手ごとに運動ベクトルを符号付き drive と無符号 energy に縮約。両手をひとつの力学系に結合する: direction = clip(dL + dR, -1, 1), power = 1 - (1-pL)(1-pR)。一方が静止しても他方の入力を弱めず、逆方向の入力は方向を相殺しても運動エネルギーを残す。250ms以上古い入力は除外。
- 音高を表す連続内部状態 p とその速度 v を、減衰付きの力学系で逐次更新:
  - dv/dt = 18 drive (0.35 + energy) − 4.8 v − 0.55 p
  - dp/dt = 6 v
- p を選択スケールの度数へヒステリシス付きで量子化。強弱と音の長さは運動エネルギーと方向に依存。フレーズモードでは発音条件を動きの変化で決め、従来モードでは位相積分で決める。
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

The mapping is coupled, continuous before quantization, causal, and interpretable. Small changes in motion affect the state trajectory rather than selecting a prerecorded phrase. A reversal of a symmetric gesture approximately reverses its scale-degree contour. Increasing motion energy can shift pitch excursion, accents, and loudness. In phrase mode the minimum interval is a rate limit, not a timing source. This is a testable starting hypothesis, not evidence of human learnability yet.

### Validation

```sh
npm test
```

Node.js 18+; no npm install is required. Synthetic tests check silence at rest, deterministic replay, gesture inversion, amplitude effects, button edges/muting, packet parsing, calibration and interrupted input, including a resting second hand, opposed gestures, partial disconnect, and dual-input replay. A mocked Web Bluetooth/DOM integration test exercises simultaneous connection, independent calibration, recording and one-sided disconnection. Phrase-mode tests cover steady motion, onset/reversal, accent, minimum spacing, rest/mute, deterministic replay, and backward compatibility for version 2 recordings. String-mode tests cover geometric string crossing, silence, continuous bowing, relative IMU movement and calibration. Physical latency, position accuracy, and musical feel remain to be tested.

### Known limitations / next experiments

- The BLE protocol is reverse-engineered and experimental. The initialization uses only fixed commands from the linked demo, never flash writes, firmware changes, or arbitrary controller commands. The gyro gain and physical axes may need calibration against real hardware/firmware.
- Two-hand fusion currently uses native sensor axes and a symmetric rule; left/right mirror transforms, more advanced mapping, haptics and MIDI output are future work.
- Actual BLE notification rate/latency depends on macOS, browser and controller. If there are no IMU readings, close the original demo, disconnect/reconnect using SYNC (wait a few seconds), and check the reported packet length. Do not repeatedly reconnect rapidly.
- A deterministic model does not guarantee generalization of perceived/played melodies. Measure motor-to-musical similarity, reproduction error, interpolation of gestures, and human prediction of unseen gestures.
- The current model is a baseline with manually chosen parameters. The phrase articulation rules are heuristic; there is no explicit harmonic or accompaniment model yet. Evaluate musicality separately from repeatability.

## Source layout

- index.html / style.css / app.js — interface, calibration, trace and recording
- joycon.js — BLE transport and packet decoder
- engine.js — deterministic dynamics
- strings.js / string-ui.js — virtual string geometry, relative IMU estimator, and page 2
- audio.js — realtime oscillator-based sound synthesis
- tests/ — offline engine and mocked dual-connection tests

See NOTICE.md for protocol references and third-party license.
