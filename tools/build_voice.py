"""Turns VOICE in plan.js into voice/voice.mp3 + voice/voice.json. Voice: Piper "ljspeech" (public-domain recordings).

python3 tools/build_voice.py <folder of vits-piper-en_US-ljspeech-high>   (needs node, ffmpeg, pip: sherpa-onnx numpy)
"""
import json, subprocess, sys
import numpy as np, sherpa_onnx as so
d = sys.argv[1]
text = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', "import('./plan.js').then(m=>console.log(JSON.stringify(m.VOICE)))"]))
tts = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(vits=so.OfflineTtsVitsModelConfig(
    model=f'{d}/en_US-ljspeech-high.onnx', tokens=f'{d}/tokens.txt', data_dir=f'{d}/espeak-ng-data', noise_scale=0.5, noise_scale_w=0.6), num_threads=4)))
sr, gap, out, idx = tts.sample_rate, 0.3, [], {}
pos = gap; out.append(np.zeros(int(gap * sr)))
for k, s in text.items():
    a = np.array(tts.generate(s, sid=0, speed=1.12 if k in ('off', 'on') else 0.92 if k in ('on_in', 'c3_total', 'set_s') else 0.85 if k[0] == 'n' and k[1:].isdigit() else 1.0).samples)
    loud = np.where(np.abs(a) > 0.006)[0]; a = a[max(0, loud[0] - 200):loud[-1] + 1500]
    a = np.tanh(a / np.sqrt(np.mean(a ** 2)) * 0.16 * 1.25)          # even loudness, for use outdoors
    a = a / max(1, np.abs(a).max() / 0.95)
    out += [a, np.zeros(int(gap * sr))]; idx[k] = [round(pos, 3), round(len(a) / sr, 3)]; pos += len(a) / sr + gap
raw = (np.concatenate(out) * 32767).astype('<i2').tobytes()
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-b:a', '48k', 'voice/voice.mp3'], input=raw, check=True)
json.dump(idx, open('voice/voice.json', 'w')); print(round(pos), 's', idx)
