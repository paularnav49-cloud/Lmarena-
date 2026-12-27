#!/usr/bin/env python3
"""Generate original local SVG shop sprites and separate the existing starter art into depth layers."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'public/assets'
DECOR = ASSETS / 'decorations'
DECOR.mkdir(parents=True, exist_ok=True)

SHADOW = '<ellipse cx="60" cy="94" rx="37" ry="13" fill="#315F49" opacity=".18"/>'
ART = {
 'pine': '<path d="M60 94V52" stroke="#785B43" stroke-width="8" stroke-linecap="round"/><path d="M60 14 31 61q29 15 58 0Z" fill="#70B879"/><path d="M60 14v54q-15 0-29-7Z" fill="#3F8C5C"/><path d="M60 33 23 77q37 18 74 0Z" fill="#7BC482"/><path d="M60 33v53q-21 0-37-9Z" fill="#438F5D"/><path d="M60 52 18 92q42 21 84 0Z" fill="#8BCD85"/><path d="M60 52v50q-22 0-42-10Z" fill="#4D9A63"/>',
 'flowers': '<ellipse cx="60" cy="91" rx="38" ry="15" fill="#6DA865"/><path d="M23 88q19-13 38 0 18-13 36 0" fill="none" stroke="#A9D975" stroke-width="8" stroke-linecap="round"/><path d="M39 91V65m20 26V52m22 38V66" stroke="#4C8756" stroke-width="4" stroke-linecap="round"/><path d="M39 80q-13-11-15 0 9 7 15 0m20-13q12-12 16 0-9 7-16 0m22 14q13-10 15 1-8 6-15-1" fill="#7DBA68"/><g fill="#F5D16F" stroke="#E8B957" stroke-width="2"><circle cx="39" cy="62" r="11"/><circle cx="59" cy="48" r="13"/><circle cx="81" cy="62" r="11"/></g><g fill="#FFF1AB"><circle cx="39" cy="62" r="4"/><circle cx="59" cy="48" r="5"/><circle cx="81" cy="62" r="4"/></g>',
 'pond': '<ellipse cx="60" cy="85" rx="48" ry="22" fill="#73A86D"/><ellipse cx="60" cy="82" rx="43" ry="18" fill="#D7EDB2"/><ellipse cx="60" cy="80" rx="37" ry="15" fill="#78C6D3"/><path d="M31 81q13-8 26-3m15 7q12 2 22-4" fill="none" stroke="#DDF8EF" stroke-width="3" stroke-linecap="round"/><ellipse cx="71" cy="76" rx="11" ry="5" fill="#7EBB70"/><path d="m71 72 4 4-4 4" fill="none" stroke="#4D8B62" stroke-width="2"/><path d="M92 82q3-11 9-15m-8 15q8-7 13-7" stroke="#4E8B57" stroke-width="3" stroke-linecap="round"/>',
 'lantern': '<ellipse cx="60" cy="95" rx="19" ry="7" fill="#6D805F"/><path d="M60 93V43" stroke="#6B5B43" stroke-width="7" stroke-linecap="round"/><path d="M46 44h28l-5-14H51Z" fill="#E4B96B" stroke="#8C6A43" stroke-width="3"/><path d="M49 45h22v25H49Z" fill="#F8D77B" stroke="#8C6A43" stroke-width="3"/><path d="M60 46v23m-11-11h22" stroke="#FFF0A8" stroke-width="2"/><path d="m45 44 15-20 15 20Z" fill="#8B6A47"/><path d="M60 24v-6" stroke="#8B6A47" stroke-width="3" stroke-linecap="round"/>',
 'bench': '<path d="M32 81v18m56-18v18" stroke="#76583F" stroke-width="6" stroke-linecap="round"/><path d="M26 63v18m68-18v18" stroke="#76583F" stroke-width="6" stroke-linecap="round"/><path d="m22 64 66-8 13 10-66 9Z" fill="#D6A76A" stroke="#8F6544" stroke-width="3"/><path d="m22 64 13 11v8L22 72Zm13 11 66-9v8l-66 9Z" fill="#A8794F"/><path d="m22 47 66-8 13 10-66 9Z" fill="#E5BC7D" stroke="#8F6544" stroke-width="3"/><path d="m22 47 13 11v8L22 55Zm13 11 66-9v8l-66 9Z" fill="#B98655"/>',
 'cottage': '<path d="m24 62 36-20 39 22v29L60 114 24 93Z" fill="#EAD4A6"/><path d="m60 82 39-18v29l-39 21Z" fill="#D7B984"/><path d="m24 62 36 20v32L24 93Z" fill="#F5E5BC"/><path d="m17 61 43-40 47 40-47 27Z" fill="#D98A8A"/><path d="m17 61 43-40 0 67Z" fill="#E8A39A"/><path d="m60 21 47 40-47 27Z" fill="#B96F72"/><path d="m17 61 43 27 47-27" fill="none" stroke="#8A5354" stroke-width="4" stroke-linecap="round"/><path d="M78 43V20l9-5 9 5v36l-9 5Z" fill="#D8B592"/><path d="m75 20 12-7 12 7-12 7Z" fill="#F1D3A7"/><path d="M44 101V79q0-8 7-4l7 4v29Z" fill="#8D654D"/><circle cx="53" cy="91" r="2" fill="#F3CF75"/><path d="M72 83V68l12-7v15Z" fill="#5C7F72" stroke="#FFF3CC" stroke-width="2"/><path d="M78 65v15m-6-4 12-7" stroke="#FFF3CC" stroke-width="2"/>',
 'oak': '<path d="M60 98V56m0 20L42 62m18 5 17-15" stroke="#795B43" stroke-width="8" stroke-linecap="round"/><path d="M25 61c-8-15 3-29 17-30 3-16 22-23 34-11 16-2 28 12 23 28 12 16 2 30-13 31-9 13-29 13-37 3-15 3-27-6-24-21Z" fill="#7FBE72"/><path d="M60 19c-13 12-17 28-13 42 3 10 9 18 15 22-8 1-14-1-18-5-15 3-27-6-24-21-8-15 3-29 17-30 3-16 14-22 23-8Z" fill="#4D9561"/><path d="M73 33q16-3 20 10" fill="none" stroke="#B6DB8A" stroke-width="4" stroke-linecap="round"/>',
 'rose': '<ellipse cx="60" cy="92" rx="37" ry="14" fill="#6FA767"/><path d="M34 91V64m26 27V49m26 42V64" stroke="#4C8756" stroke-width="4" stroke-linecap="round"/><path d="M34 80q-13-11-15 0 9 7 15 0m26-13q12-12 16 0-9 7-16 0m26 14q13-10 15 1-8 6-15-1" fill="#7DBA68"/><g fill="#E99BA5" stroke="#C97686" stroke-width="2"><circle cx="34" cy="59" r="11"/><circle cx="60" cy="45" r="13"/><circle cx="86" cy="59" r="11"/></g><g fill="#F8C2C4"><circle cx="34" cy="59" r="4"/><circle cx="60" cy="45" r="5"/><circle cx="86" cy="59" r="4"/></g>',
 'rocks': '<path d="m20 84 17-24 23 4 12 25-22 15-28-6Z" fill="#AAB6A0"/><path d="m20 84 30 8 22-3-22 15-28-6Z" fill="#7F927F"/><path d="m37 60 13 32 22-3-12-25Z" fill="#C6CEB8"/><path d="m63 78 12-18 22 3 10 22-18 13-25-4Z" fill="#AAB6A0"/><path d="m63 78 26 5 18 2-18 13-25-4Z" fill="#7F927F"/><path d="m75 60 14 23 18 2-10-22Z" fill="#C6CEB8"/>',
 'bushes': '<ellipse cx="60" cy="94" rx="43" ry="13" fill="#5E9560"/><path d="M18 81c-5-16 8-29 22-25 5-18 28-21 37-3 17-3 29 11 24 27 7 15-11 25-25 18-10 10-26 10-34 0-13 6-29-2-24-17Z" fill="#78B875"/><path d="M60 52c-15 10-18 24-13 39-9 7-20 7-28 1-8-9-6-20 1-28 5-8 10-9 16-8 6-10 14-14 24-4Z" fill="#4F9862"/><g fill="#D97C75"><circle cx="43" cy="69" r="4"/><circle cx="76" cy="62" r="4"/><circle cx="84" cy="82" r="4"/><circle cx="57" cy="84" r="4"/></g>',
 'fountain': '<ellipse cx="60" cy="96" rx="42" ry="15" fill="#9AAE9A"/><ellipse cx="60" cy="90" rx="39" ry="14" fill="#D7E3C6"/><ellipse cx="60" cy="88" rx="31" ry="10" fill="#78C6D3"/><path d="M50 84V62h20v22" fill="#B9C8AD"/><ellipse cx="60" cy="62" rx="24" ry="9" fill="#E3E9CF"/><ellipse cx="60" cy="60" rx="19" ry="6" fill="#8CD4DC"/><path d="M60 58V35" stroke="#A4B79D" stroke-width="10"/><ellipse cx="60" cy="35" rx="13" ry="5" fill="#E3E9CF"/><path d="M60 34q-12-16-23-2m23 2q12-16 23-2m-23 2v-14" fill="none" stroke="#8CD4DC" stroke-width="3" stroke-linecap="round"/><path d="M45 60q-7 9-10 17m40-17q7 9 10 17" fill="none" stroke="#B9EFF0" stroke-width="3" stroke-linecap="round"/>',
 'bridge': '<path d="m18 77 40-24 44 25-40 25Z" fill="#A97A4F"/><path d="m18 77 44 26 40-25v8l-40 25-44-26Z" fill="#7D593F"/><path d="m28 74 40 23m-28-30 40 23m-28-30 40 23m-28-30 40 23" stroke="#E0B77A" stroke-width="4"/><path d="M18 76V48m44 55V75m40-22V25M58 53V25" stroke="#74553C" stroke-width="5" stroke-linecap="round"/><path d="m18 48 40-23 44 25M18 60l40-23 44 25" fill="none" stroke="#D4A66A" stroke-width="5" stroke-linecap="round"/>',
 'garden-sign': '<path d="M60 99V42" stroke="#795B43" stroke-width="7" stroke-linecap="round"/><path d="m25 44 35-13 35 13v31L60 89 25 75Z" fill="#E4BB73" stroke="#A57A49" stroke-width="3"/><path d="m25 44 35 13 35-13" fill="none" stroke="#F8DB98" stroke-width="3"/><path d="M45 62q15-8 30 0m-24 8q9-5 18 0" stroke="#8A6543" stroke-width="3" stroke-linecap="round"/><path d="M60 30v-8m-8 4h16" stroke="#7BAA66" stroke-width="3" stroke-linecap="round"/>',
 'birdbath': '<ellipse cx="60" cy="96" rx="23" ry="8" fill="#A8B49A"/><path d="M54 91V63h12v28" fill="#BBC8AA"/><path d="M54 91q6 4 12 0" fill="none" stroke="#82977E" stroke-width="3"/><ellipse cx="60" cy="62" rx="36" ry="13" fill="#DCE5C8"/><ellipse cx="60" cy="59" rx="29" ry="9" fill="#83CCD6"/><path d="M39 59q21-6 42 0" fill="none" stroke="#DDF8EF" stroke-width="2"/><path d="M83 42q7-8 13-3-2 6-8 6l-4 4" fill="#D99277"/><circle cx="94" cy="38" r="3" fill="#D99277"/>'
}

for name, art in ART.items():
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120" fill="none"><title>{name.replace("-", " ").title()}</title>{SHADOW}{art}</svg>\n'
    (DECOR / f'{name}.svg').write_text(svg)

original = (ASSETS / 'island.svg').read_text()
start = original.index('  <defs>')
end = original.index('  </defs>') + len('  </defs>')
defs_block = original[start:end]
# Keep the original static scene unchanged for Home/onboarding; the interactive scene uses separated layers.
terrain = original
for match in re.findall(r'  <g filter="url\(#soft\)">.*?</g>\n', terrain, flags=re.S):
    terrain = terrain.replace(match, '')
# Cottage: shadow and paths from the original, ending immediately before the ground flowers.
cottage_start = terrain.index('  <ellipse cx="372" cy="271"')
cottage_end = terrain.index('  <g><use href="#flower"')
cottage = terrain[cottage_start:cottage_end]
terrain = terrain[:cottage_start] + terrain[cottage_end:]
(ASSETS / 'island-terrain.svg').write_text(terrain)

for name, viewbox, content in [
    ('starter-pine', '-45 -95 90 125', '<use href="#pine-tree"/>'),
    ('starter-round', '-45 -105 90 130', '<use href="#round-tree"/>'),
    ('starter-cottage', '295 145 175 190', cottage),
]:
    (ASSETS / f'{name}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}" fill="none">{defs_block}{content}</svg>\n')
print(f'Generated {len(ART)} catalogue sprites and 4 starter layer assets.')
