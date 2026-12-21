"""Run with Python 3 and eSpeak NG to rebuild the demo WAVs and print turn boundaries."""

import io
import subprocess
import wave
from array import array
from pathlib import Path


clips = {
    "meeting-receipts": [
        "Can you bring the blue folder to the meeting?",
        "Sure. Do you need the receipts too?",
        "Yes, please put them inside the folder.",
    ],
    "train-platform": [
        "Did they change our platform?",
        "Yes, the train leaves from platform six now.",
        "Good thing we checked.",
    ],
    "bakery-pickup": [
        "Your order is ready for pickup.",
        "Thanks. What time does the bakery close?",
        "We'll be here until seven.",
    ],
    "library-keys": [
        "I found some keys by the library stairs.",
        "Is there a red tag on them?",
        "Yes, with a little silver star.",
        "Those are mine. Thank you!",
    ],
    "garden-shift": [
        "Can we swap shifts at the garden?",
        "Of course. I'll take Saturday morning.",
        "Perfect. I'll cover Sunday for you.",
    ],
    "photo-prints": [
        "How many prints should I order?",
        "Two of the sunset and one of the bridge.",
        "Do you want a white border?",
        "Just on the bridge photo, please.",
    ],
}

output = Path(__file__).resolve().parents[1] / "public" / "audio"
output.mkdir(parents=True, exist_ok=True)
rate = 22050
voices = [("en-us+f3", "154"), ("en-gb+m3", "161")]


def speak(text, voice, speed):
    raw = subprocess.check_output([
        "espeak-ng", "-D", "-z", "-v", voice, "-s", speed, "--stdout", text
    ])
    with wave.open(io.BytesIO(raw)) as audio:
        assert (audio.getframerate(), audio.getsampwidth(), audio.getnchannels()) == (rate, 2, 1)
        samples = array("h", audio.readframes(audio.getnframes()))
    first = next(index for index, sample in enumerate(samples) if abs(sample) > 30)
    tail = next(index for index, sample in enumerate(reversed(samples)) if abs(sample) > 30)
    gain = 26000 / max(map(abs, samples))
    return array("h", (round(sample * gain) for sample in samples[first:len(samples) - tail]))


for name, lines in clips.items():
    print(name)
    with wave.open(str(output / f"{name}.wav"), "wb") as track:
        track.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        track.writeframes(bytes(2 * round(rate * 0.18)))
        for index, line in enumerate(lines):
            start = track.tell() / rate
            track.writeframes(speak(line, *voices[index % 2]).tobytes())
            print(f"  {start:.2f} - {track.tell() / rate:.2f}  {line}")
            track.writeframes(bytes(2 * round(rate * 0.36)))
