// Builds Marktstau levels off the main thread (big levels take up to a second on a phone).
import { generate } from '../shared/stau.js';

self.onmessage = (e) => self.postMessage({ level: e.data, board: generate(e.data) });
