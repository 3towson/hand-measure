"""Build the printable measuring mat for scans without LiDAR: mat/hm-mat-a4.svg, .json and (optionally) .pdf.

The mat is an A4 sheet with ArUco markers (dictionary ARUCO_MIP_36h12, the one js-aruco2 and OpenCV both read) around
the border. The hand lies palm-up in the middle, fingertips toward the top edge, the palm covering a pale palm-shaped
patch that is smaller than any adult palm: placed right, the hand hides it, so nothing printed lies next to the fingers,
whose edges are measured (an outline around the fingers would be mistaken for finger edges). Two short ticks at the
sides show where the wrist goes. From the markers seen in a frame the measuring code can work out where the table is,
how the camera is tilted and how big a millimetre is, which is what it takes from LiDAR today.

    python tools/make_mat.py            # writes mat/hm-mat-a4.svg and mat/hm-mat-a4.json
    python tools/make_mat.py --pdf      # also mat/hm-mat-a4.pdf (needs: pip install playwright; playwright install chromium)

mat/hm-mat-a4.json is the layout the measuring code reads: paper and marker size in mm and the four corners of each
marker's black square, in mm on the paper (x to the right, y down the page toward the wrist), in the order
top-left, top-right, bottom-right, bottom-left as the marker is printed, and where the printed guides are. Change the
layout only together with VERSION: printed mats keep the old one.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'mat')
NAME = 'hm-mat-a4'
VERSION = 2                     # 1: markers only (never printed); 2: palm patch and wrist ticks added
PAPER = (210.0, 297.0)          # A4, mm
MARGIN = 12.0                   # paper edge to the markers' outer edge (printers leave 3-5 mm blank)
MARK = 22.0                     # side of a marker's black square, mm (8 cells of 2.75 mm: 1 border + 6 bits + 1 border)
PER_ROW, PER_COL = 5, 7         # markers along the top/bottom edge and along the left/right edge (corners shared)
# Palm patch: smaller than the palm of a small adult hand (about 70 mm wide, 90 mm from wrist crease to the knuckles),
# so it stays hidden when the palm is placed over it. With the palm here the middle fingertip lands below the top
# markers and the wrist crease near the ticks for hand lengths of about 165-210 mm.
PALM = {'x': 75.0, 'y': 151.0, 'w': 50.0, 'h': 62.0, 'r': 16.0}
WRIST_Y = 233.0                 # wrist-crease ticks, mm from the top
TICKS = [(38.0, 50.0), (160.0, 172.0)]

# ARUCO_MIP_36h12, first 20 codes, as in js-aruco2 src/aruco.js (each code: 36 bits, row by row, 1 = white cell)
CODES = [0xd2b63a09d, 0x6001134e5, 0x1206fbe72, 0xff8ad6cb4, 0x85da9bc49, 0xb461afe9c, 0x6db51fe13, 0x5248c541f,
         0x8f34503, 0x8ea462ece, 0xeac2be76d, 0x1af615c44, 0xb48a49f27, 0x2e4e1283b, 0x78b1f2fa8, 0x27d34f57e,
         0x89222fff1, 0x4c1669406, 0xbf49b3511, 0xdc191cd5d]


def layout():
    """Top-left corner (mm) of each marker, clockwise from the paper's top-left corner."""
    W, H = PAPER
    x0, x1, y0, y1 = MARGIN, W - MARGIN - MARK, MARGIN, H - MARGIN - MARK
    xs = [x0 + (x1 - x0) * i / (PER_ROW - 1) for i in range(PER_ROW)]
    ys = [y0 + (y1 - y0) * i / (PER_COL - 1) for i in range(PER_COL)]
    pos = [(x, y0) for x in xs]                                  # top, left to right
    pos += [(x1, y) for y in ys[1:]]                             # right, top to bottom
    pos += [(x, y1) for x in reversed(xs[:-1])]                  # bottom, right to left
    pos += [(x0, y) for y in reversed(ys[1:-1])]                 # left, bottom to top
    assert len(pos) <= len(CODES)
    return pos


def marker_svg(code, x, y):
    cell = MARK / 8
    bits = format(code, '036b')
    out = [f'<rect x="{x:.3f}" y="{y:.3f}" width="{MARK:.3f}" height="{MARK:.3f}" fill="#000"/>']
    for r in range(6):
        for c in range(6):
            if bits[r * 6 + c] == '1':
                out.append(f'<rect x="{x + (c + 1) * cell:.3f}" y="{y + (r + 1) * cell:.3f}" '
                           f'width="{cell + 0.01:.3f}" height="{cell + 0.01:.3f}" fill="#fff"/>')
    return ''.join(out)


def build():
    W, H = PAPER
    pos = layout()
    span_x = W - 2 * MARGIN
    span_y = H - 2 * MARGIN
    font = "font-family=\"'IBM Plex Sans Thai','Leelawadee UI',Tahoma,Loma,sans-serif\" fill=\"#555\""
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}mm" height="{H}mm" viewBox="0 0 {W} {H}">',
           f'<rect width="{W}" height="{H}" fill="#fff"/>']
    for i, (x, y) in enumerate(pos):
        svg.append(marker_svg(CODES[i], x, y))
    P = PALM
    svg.append(f'<rect x="{P["x"]}" y="{P["y"]}" width="{P["w"]}" height="{P["h"]}" rx="{P["r"]}" fill="#dedede"/>')
    cx, cy = P['x'] + P['w'] / 2, P['y'] + P['h'] / 2
    for k, line in enumerate(['วางฝ่ามือ', 'ทับให้มิด']):
        svg.append(f'<text x="{cx}" y="{cy - 1 + k * 5.5}" font-size="4.2" text-anchor="middle" {font}>{line}</text>')
    for x0, x1 in TICKS:
        svg.append(f'<line x1="{x0}" y1="{WRIST_Y}" x2="{x1}" y2="{WRIST_Y}" stroke="#a8a8a8" stroke-width="0.5"/>')
        svg.append(f'<text x="{(x0 + x1) / 2}" y="{WRIST_Y - 1.8}" font-size="2.8" text-anchor="middle" {font}>ข้อมือ</text>')
    svg.append(f'<text x="{W / 2}" y="{MARGIN - 4.5}" font-size="3" text-anchor="middle" {font}>'
               f'แผ่นวัดมือ {NAME} v{VERSION} · พิมพ์ขนาดจริง 100% (Actual size) ห้ามย่อหรือขยาย · '
               f'หงายมือขวา ปลายนิ้วไปทางนี้ ↑</text>')
    svg.append(f'<text x="{W / 2}" y="{H - MARGIN + 7}" font-size="3" text-anchor="middle" {font}>'
               f'เช็กขนาดด้วยไม้บรรทัด: ขอบนอกสี่เหลี่ยมดำ ซ้ายสุดถึงขวาสุด {span_x:.0f} มม. · '
               f'บนสุดถึงล่างสุด {span_y:.0f} มม. · ข้อมือไปทางนี้ ↓</text>')
    svg.append('</svg>')
    info = {
        'name': NAME, 'version': VERSION, 'units': 'mm',
        'paper': {'w': W, 'h': H},
        'dictionary': 'ARUCO_MIP_36h12', 'markerSize': MARK,
        'axes': 'x to the right, y down the page (toward the wrist); heights are measured up from the paper',
        'corners': 'black square of each marker: top-left, top-right, bottom-right, bottom-left as printed',
        'check': {'outerWidth': span_x, 'outerHeight': span_y},
        'guides': {'palmPatch': {**PALM, 'note': 'pale rounded rectangle the palm must hide; ignore it as background'},
                   'wristTicks': [[[x0, WRIST_Y], [x1, WRIST_Y]] for x0, x1 in TICKS]},
        'markers': [{'id': i, 'corners': [[x, y], [x + MARK, y], [x + MARK, y + MARK], [x, y + MARK]]}
                    for i, (x, y) in enumerate(pos)],
    }
    return '\n'.join(svg) + '\n', info


def write_pdf(svg_path, pdf_path):
    from playwright.sync_api import sync_playwright
    W, H = PAPER
    with sync_playwright() as p:
        exe = os.environ.get('CHROME')
        b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
        pg = b.new_page()
        svg = open(svg_path, encoding='utf-8').read()
        pg.set_content('<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:%smm %smm;margin:0}'
                       'html,body{margin:0;padding:0}svg{display:block}</style></head><body>%s</body></html>' % (W, H, svg))
        pg.pdf(path=pdf_path, width=f'{W}mm', height=f'{H}mm', print_background=True,
               margin={'top': '0', 'right': '0', 'bottom': '0', 'left': '0'}, prefer_css_page_size=True)
        b.close()


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    svg, info = build()
    svg_path = os.path.join(OUT, NAME + '.svg')
    open(svg_path, 'w', encoding='utf-8', newline='\n').write(svg)
    open(os.path.join(OUT, NAME + '.json'), 'w', encoding='utf-8', newline='\n').write(json.dumps(info, indent=1) + '\n')
    print('markers', len(info['markers']), '->', os.path.relpath(svg_path, ROOT))
    if '--pdf' in sys.argv:
        write_pdf(svg_path, os.path.join(OUT, NAME + '.pdf'))
        print('pdf ->', os.path.join('mat', NAME + '.pdf'))
