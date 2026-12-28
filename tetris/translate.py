"""One JSON array of verse lines per turn. Keep the model loaded between turns."""
import json
from pathlib import Path
import sys

import ctranslate2
from opencc import OpenCC
import sentencepiece as spm

root = Path(sys.prefix) / "translate-zh_en-1_9"
simplify = OpenCC("t2s")
tokenizer = spm.SentencePieceProcessor(model_file=str(root / "sentencepiece.model"))
model = ctranslate2.Translator(str(root / "model"), device="cpu", compute_type="int8", intra_threads=2)


def translate(lines):
    # Keep empty and punctuation-only rows aligned without inventing words.
    output = [line.replace("。", ".").replace("，", ",") for line in lines]
    indices = [i for i, line in enumerate(lines) if any(c.isalnum() for c in line)]
    inputs = [tokenizer.encode(simplify.convert(lines[i]).strip(" ，。"), out_type=str) for i in indices]
    if inputs:
        results = model.translate_batch(inputs, beam_size=3, max_decoding_length=48, no_repeat_ngram_size=4)
        for i, result in zip(indices, results, strict=True):
            output[i] = "".join(result.hypotheses[0]).replace("▁", " ").strip()
    return output


for request in sys.stdin:
    print(json.dumps(translate(json.loads(request))), flush=True)
