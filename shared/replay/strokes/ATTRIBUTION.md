# Stroke Recordings Attribution

- `smooth-pressure-change.json` is taken from [Stroke Corpus](https://github.com/TheSevenPens/StrokeCorpus) by **TheSevenPens** (`traces/smooth-pressure-change-intuosprolarge-2025-20261008-210456.json`), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- `strokes-data.js` embeds stroke index 0 of `smooth-pressure-change.json` unchanged (preserving original formatVersion 8 metadata, columns, and reading arrays) as a JS global so offline (`file://`) tests and the Stage 2 brush preview can load it without `fetch()` CORS restrictions.
