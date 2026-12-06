# tesseract

The **tesseract** investor site presents the four-wall Linux kernel containment architecture and fail-closed behavioral evidence model for autonomous AI agents, alongside the current prototype validation scope and explicit non-claims.

- **Live Site:** https://selimyilmz.github.io/tesseract/
- **Walkthrough requests:** [Email the founder](mailto:selyilmaz26@ku.edu.tr?subject=Tesseract%20walkthrough).

## Local Preview

```bash
python -m http.server 8765 --bind 127.0.0.1 --directory site
```

## Verification

```bash
node --check site/tesseract-plate.js
node scripts/check_mark_geometry.js
node scripts/check_mark_motion.js
python3 scripts/check_contrast.py site/styles.css
python3 scripts/check_site.py site
```
