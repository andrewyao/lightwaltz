"""An original slow waltz in D minor, its eight bars repeated to the length of the
routine. No soundfont or media required."""
import json, os, wave
from math import pi
from pathlib import Path

import numpy as np

RATE = 48000
BEAT = 60 / 90
out = Path(os.environ.get('WALTZ_OUT', 'renders/competition'))
motion = json.loads((out/'motion.json').read_text())
BEATS = len(motion['frames'])//motion['framesPerBeat']
SIZE = int(BEATS * BEAT * RATE)
mix = np.zeros((SIZE, 2))
rng = np.random.default_rng(37)

# Bass, piano on two and three, inner string voices, tune (pitch, duration).
bars = [
    (38, [53,57,64], [50,57,65], [(74,1.5),(76,.5),(77,1)]),
    (37, [52,55,61], [49,55,64], [(76,2),(69,.5),(73,.5)]),
    (36, [53,57,62], [48,57,65], [(74,1),(77,1),(81,1)]),
    (34, [50,57,65], [46,58,62], [(84,1.5),(82,.5),(81,1)]),
    (31, [50,58,65], [43,58,65], [(79,1.5),(77,.5),(74,1)]),
    (33, [53,57,62], [45,57,65], [(69,.5),(74,.5),(77,1),(76,.5),(74,.5)]),
    (33, [52,55,61], [45,55,64], [(76,1),(79,.5),(76,.5),(73,1)]),
    (38, [53,57,62], [50,57,65], [(74,3)]),
]

# Repeat the tune, and always finish on its closing cadence.
count = -(-BEATS//3)
order = [i%8 for i in range(count)]
order[-2:] = [6,7][-count:]

def note(pitch, at, length, power, pan, bowed=False):
    i = int(round(at*BEAT*RATE))
    if i >= SIZE: return
    length *= BEAT
    stop = min(SIZE, i + int((length+(.51 if bowed else .8))*RATE))
    t = np.arange(stop-i)/RATE
    freq = 440*2**((pitch-69)/12)
    tau = 2*pi*freq*t
    if bowed:
        # Independent players, bow attacks and vibrato rates. Slightly
        # different phases keep the section broad at the end of a swell.
        for seat in range(4):
            phase = tau*(1+(seat-1.5)*.0026)
            phase += freq*.00068*np.sin(2*pi*rng.uniform(4.8,5.7)*t+rng.uniform(0,6))
            phase += rng.uniform(-pi,pi)
            s = np.zeros_like(t)
            for k in range(1,15):
                s += np.sin(k*phase+rng.uniform(0,6)) * (k**-.97)*np.exp(-freq*k/4100)
            env = (1-np.exp(-t/.125))**2*np.exp(-np.maximum(0,t-length)/.139)
            env *= .65+.35*np.sin(pi*np.minimum(1,t/length))
            place = np.clip(pan+.27*(seat-1.5),-.93,.93)
            mix[i:stop] += (s*power*env*.42)[:,None]*np.sqrt([1-place,1+place])
    else:
        # A struck string's high partials start bright and decay first.
        s = np.zeros_like(t)
        for k,amp in enumerate([1,.54,.215,.135,.071,.047,.02,.024,.009,.013],1):
            phase = k*tau*(1+.00014*k*k)
            decay = .57+.00125*freq+.31*k+.035*k*k
            s += amp*(np.sin(phase)+.53*np.sin(phase*1.0014))*np.exp(-t*decay)
        env = (1-np.exp(-t/.0035))*np.exp(-np.maximum(0,t-length)/.102)
        mix[i:stop] += (s*power*env)[:,None]*np.sqrt([1-pan,1+pan])

for bar,part in enumerate(order):
    bass,chord,strings,melody = bars[part]
    beat = 3*bar
    weight = [.76,.68,.91,1,.86,.98,1.04,.84][part]
    note(bass,beat,2.5,.28*weight,-.13)
    note(bass+12,beat+.014,1.85,.12*weight,-.22)
    for j,p in enumerate(chord):
        if part==7:
            note(p,beat+j*.034,2.6,.12,-.18)
        else:
            note(p,beat+.975+j*.011,.66,.123*weight,-.23)
            note(p,beat+2.018+j*.012,.50,.085*weight,-.08)
        note(strings[j],beat+.018*j,2.85,.095*weight,(j-1)*.32,True)
    for p,length in melody:
        note(p,beat,length*.95,.223*weight,.16)
        if length>=1:
            note(p,beat+.02,length-.035,.05*weight,.25,True)
        beat += length
    assert beat==3*(bar+1)

# Separate early reflections and diffuse hall tails for each channel.
for ch in range(2):
    impulse = rng.normal(size=2*RATE)
    t = np.arange(impulse.size)/RATE
    impulse *= .007*np.exp(-4.45*t)*(t>.028)
    for delay,gain in [(.022,.16),(.052,.123),(.089,.074)]:
        impulse[int((delay+.007*ch)*RATE)]+=gain
    n=1<<(SIZE+len(impulse)).bit_length()
    wet=np.fft.irfft(np.fft.rfft(mix[:,ch],n)*np.fft.rfft(impulse,n))
    mix[:,ch]+=wet[:SIZE]
mix[-RATE:] *= np.cos(np.linspace(0,pi/2,RATE))[:,None]**2
mix = np.tanh(mix*1.14)
pcm = (mix*(.55*32767/np.max(abs(mix)))).astype('<i2')
with wave.open(str(out/'waltz.wav'),'wb') as wav:
    wav.setparams((2,2,RATE,0,'NONE','none'))
    wav.writeframes(pcm.tobytes())
