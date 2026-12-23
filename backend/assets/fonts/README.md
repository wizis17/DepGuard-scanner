# Report fonts

`Geist-Regular.ttf` and `Geist-Bold.ttf` are from the `geist` npm package, version 1.10.0 (`dist/fonts/geist-sans/`), by Vercel in collaboration with basement.studio, under the SIL Open Font License 1.1 (`LICENSE.txt`). The PDF report (tracker 13.2, guide D47) embeds them.

**Modified.** The GSUB table (ligatures and other glyph substitutions) was removed with `node scripts/strip-font-ligatures.mjs assets/fonts/Geist-Regular.ttf assets/fonts/Geist-Bold.ttf`. All other tables are unchanged. Reasons:

- A ligature such as "fi" is one glyph, and it copies out of a PDF wrongly ("Suggested fx"). A command copied from the report must be exactly what it shows.
- Turning ligatures off on each text call instead makes pdfkit skip its layout cache, which made rendering about 11 times slower.

The OFL allows modified versions under the same licence, and Geist declares no Reserved Font Name.
