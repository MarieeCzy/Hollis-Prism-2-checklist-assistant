// Silnik OCR i dane językowe trafiają do buildu, żeby odczyt ze zdjęcia działał offline.
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('public/ocr', { recursive: true });
copyFileSync('node_modules/tesseract.js/dist/worker.min.js', 'public/ocr/worker.min.js');
copyFileSync('node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'public/ocr/core.wasm.js');
copyFileSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'public/ocr/eng.traineddata.gz');
