"""Marker dictionary for the car capture pattern.

6x6-bit square markers (8x8 modules with the black border), read by OpenCV's ArUco
detector. Every code differs from every other code, in each of its 4 rotations and
their mirror images, by at least MIN_DISTANCE bits, so a marker seen on a mirrored
UV island is never read as another marker.
"""
import json
from pathlib import Path

import numpy as np

BITS = 6
MIN_DISTANCE = 7
DICT_PATH = Path(__file__).with_name('dictionary_6x6.json')


def _orientations(codes: np.ndarray) -> np.ndarray:
    """codes (K, 6, 6) uint8 -> (K, 8, 6, 6): 4 rotations and their mirrors."""
    out = []
    for flip in (False, True):
        c = codes[:, :, ::-1] if flip else codes
        for k in range(4):
            out.append(np.rot90(c, k, axes=(1, 2)))
    return np.stack(out, axis=1)


def _pack(bits: np.ndarray) -> np.ndarray:
    """(..., 6, 6) uint8 -> (...) uint64."""
    flat = bits.reshape(*bits.shape[:-2], BITS * BITS).astype(np.uint64)
    weights = (np.uint64(1) << np.arange(BITS * BITS, dtype=np.uint64))
    return (flat * weights).sum(axis=-1, dtype=np.uint64)


def generate(count: int, seed: int = 397, min_distance: int = MIN_DISTANCE) -> np.ndarray:
    rng = np.random.default_rng(seed)
    accepted_bits: list[np.ndarray] = []
    accepted = np.zeros(0, dtype=np.uint64)
    while len(accepted_bits) < count:
        cand = rng.integers(0, 2, size=(512, BITS, BITS), dtype=np.uint8)
        orient = _pack(_orientations(cand))  # (K, 8)
        # Unambiguous on its own: each other orientation of a code is far from it.
        self_d = np.bitwise_count(orient[:, 1:] ^ orient[:, :1]).min(axis=1)
        ok = self_d >= min_distance
        if accepted.size:
            d = np.bitwise_count(orient[:, :, None] ^ accepted[None, None, :]).min(axis=(1, 2))
            ok &= d >= min_distance
        for i in np.nonzero(ok)[0]:
            new = np.array([orient[i, 0]], dtype=np.uint64)
            # Codes taken earlier in this batch weren't in the check above.
            recent = accepted[-512:]
            if recent.size and np.bitwise_count(orient[i][:, None] ^ recent[None, :]).min() < min_distance:
                continue
            accepted_bits.append(cand[i])
            accepted = np.concatenate([accepted, new])
            if len(accepted_bits) >= count:
                break
    return np.stack(accepted_bits)


def save(bits: np.ndarray, min_distance: int) -> None:
    DICT_PATH.write_text(json.dumps({
        'bits': BITS,
        'min_distance': min_distance,
        'codes': [''.join(str(b) for b in code.flatten()) for code in bits],
    }))


def load() -> tuple[np.ndarray, int]:
    data = json.loads(DICT_PATH.read_text())
    codes = np.array([[int(c) for c in s] for s in data['codes']], dtype=np.uint8).reshape(-1, BITS, BITS)
    return codes, data['min_distance']


def opencv_dictionary(codes: np.ndarray, min_distance: int):
    import cv2
    byte_list = np.concatenate([cv2.aruco.Dictionary.getByteListFromBits(c) for c in codes], axis=0)
    return cv2.aruco.Dictionary(byte_list, BITS, (min_distance - 1) // 2)


if __name__ == '__main__':
    import sys
    import time
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 4096
    t = time.time()
    bits = generate(n)
    print(f'{len(bits)} codes in {time.time() - t:.1f}s')
    save(bits, MIN_DISTANCE)
