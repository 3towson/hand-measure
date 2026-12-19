"""Build "Product Backlog.xlsx" from what the planning bots wrote (see planning/AGENTS.md).

    pip install openpyxl
    python planning/make_backlog_xlsx.py                      # reads planning/out/, writes planning/out/Product Backlog.xlsx
    python planning/make_backlog_xlsx.py --dir <folder> --xlsx <file>

Needs out/backlog.csv. Every other input is optional: a missing one gives a sheet that says which file is missing.
Sheets: Summary, Backlog, Sprint Plan, BMC, Feasibility, Tech & Cost, Risks, DoD.
"""
import csv, datetime, os, sys
from collections import Counter, defaultdict

try:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.datavalidation import DataValidation
except ImportError:
    raise SystemExit('needs openpyxl: pip install openpyxl')

HERE = os.path.dirname(os.path.abspath(__file__))
BACKLOG_COLS = [  # csv key, header shown, width
    ('id', 'รหัส', 8), ('epic', 'Epic', 16), ('title', 'งาน', 30), ('user_story', 'User Story', 48),
    ('persona', 'Persona', 14), ('priority', 'ความสำคัญ', 11), ('business_value', 'คุณค่า (1-10)', 10),
    ('story_points', 'Story Points', 9), ('risk', 'ความเสี่ยง', 9), ('depends_on', 'ต้องทำหลัง', 12),
    ('owner', 'ผู้รับผิดชอบ', 12), ('status', 'สถานะ', 12), ('acceptance_criteria', 'เกณฑ์รับงาน', 56),
    ('sprint', 'Sprint', 9), ('notes', 'หมายเหตุ', 36)]
BMC_ORDER = ['Customer Segments', 'Value Propositions', 'Channels', 'Customer Relationships', 'Revenue Streams',
             'Key Resources', 'Key Activities', 'Key Partners', 'Cost Structure']

HEAD = PatternFill('solid', fgColor='1F3864')
HEAD_FONT = Font(bold=True, color='FFFFFF')
TITLE = Font(bold=True, size=14)
BOLD = Font(bold=True)
WRAP = Alignment(wrap_text=True, vertical='top')
THIN = Side(style='thin', color='BFBFBF')
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
FILL = {'Must': 'F8CBAD', 'Should': 'FFE699', 'Could': 'C6E0B4', "Won't": 'D9D9D9',
        'Done': 'C6E0B4', 'In progress': 'FFE699', 'To do': 'FFFFFF'}


def read_csv(path):
    if not os.path.isfile(path):
        return None
    with open(path, encoding='utf-8-sig', newline='') as f:
        return [{k.strip(): (v or '').strip() for k, v in row.items() if k} for row in csv.DictReader(f)]


def read_text(path):
    if not os.path.isfile(path):
        return None
    with open(path, encoding='utf-8-sig') as f:
        return f.read()


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def header(ws, row, names, widths=None):
    for c, name in enumerate(names, 1):
        cell = ws.cell(row=row, column=c, value=name)
        cell.fill, cell.font, cell.alignment, cell.border = HEAD, HEAD_FONT, Alignment(wrap_text=True, vertical='center'), BOX
        if widths:
            ws.column_dimensions[get_column_letter(c)].width = widths[c - 1]


def missing(ws, name):
    ws['A1'] = f'ยังไม่มีไฟล์ {name}: รัน bot ที่เขียนไฟล์นี้ก่อน (ดู planning/AGENTS.md)'
    ws['A1'].font = BOLD


def markdown_sheet(ws, text, name, width=110):
    if text is None:
        return missing(ws, name)
    ws.column_dimensions['A'].width = width
    r = 1
    for line in text.splitlines():
        s = line.rstrip()
        if not s.strip():
            r += 1
            continue
        cell = ws.cell(row=r, column=1)
        if s.startswith('#'):
            cell.value = s.lstrip('#').strip()
            cell.font = TITLE if s.startswith('# ') else BOLD
        elif s.lstrip().startswith(('- ', '* ')):
            indent = (len(s) - len(s.lstrip())) // 2
            cell.value = '    ' * indent + '• ' + s.lstrip()[2:]
        else:
            cell.value = s
        cell.alignment = WRAP
        r += 1


def table_sheet(ws, rows, cols, name, fills=None):
    """cols: list of (key, header, width). fills: key -> function(value) giving a colour or None."""
    if rows is None:
        return missing(ws, name)
    header(ws, 1, [h for _, h, _ in cols], [w for _, _, w in cols])
    for r, row in enumerate(rows, 2):
        for c, (key, _, _) in enumerate(cols, 1):
            v = row.get(key, '')
            n = num(v)
            cell = ws.cell(row=r, column=c, value=n if n is not None and key not in ('id', 'sprint', 'depends_on') else v)
            cell.alignment, cell.border = WRAP, BOX
            colour = fills.get(key, lambda _: None)(v) if fills else None
            if colour:
                cell.fill = PatternFill('solid', fgColor=colour)
    ws.freeze_panes = 'B2'
    ws.auto_filter.ref = f'A1:{get_column_letter(len(cols))}{max(2, len(rows) + 1)}'


def backlog_sheet(ws, rows):
    for row in rows:
        row['acceptance_criteria'] = row.get('acceptance_criteria', '').replace(' | ', '\n')
    table_sheet(ws, rows, BACKLOG_COLS, 'backlog.csv',
                fills={'priority': lambda v: FILL.get(v), 'status': lambda v: FILL.get(v)})
    n = len(rows) + 1
    for key, options in [('priority', '"Must,Should,Could,Won\'t"'), ('status', '"Done,In progress,To do"')]:
        col = get_column_letter([k for k, _, _ in BACKLOG_COLS].index(key) + 1)
        dv = DataValidation(type='list', formula1=options, allow_blank=True)
        ws.add_data_validation(dv)
        dv.add(f'{col}2:{col}{max(2, n)}')


def summary_sheet(ws, rows, sprints, srcdir):
    ws.column_dimensions['A'].width = 34
    for c in 'BCDEFG':
        ws.column_dimensions[c].width = 14
    ws['A1'] = 'Product Backlog: Hand × Mouse Fit'
    ws['A1'].font = TITLE
    rel = os.path.relpath(srcdir, os.path.dirname(HERE))
    ws['A2'] = f'สร้างเมื่อ {datetime.date.today().isoformat()} จาก {srcdir if rel.startswith("..") else rel}'
    open_rows = [x for x in rows if x.get('status') != 'Done']
    pts = lambda xs: sum(num(x.get('story_points')) or 0 for x in xs)
    r = 4
    for label, value in [('งานทั้งหมด', len(rows)), ('งานที่เสร็จแล้ว', len(rows) - len(open_rows)),
                         ('งานที่ยังไม่เสร็จ', len(open_rows)), ('Story point ที่ยังไม่เสร็จ', pts(open_rows))]:
        ws.cell(row=r, column=1, value=label).font = BOLD
        ws.cell(row=r, column=2, value=value)
        r += 1

    def block(title, key, order=None):
        nonlocal r
        r += 1
        header(ws, r, [title, 'จำนวนงาน', 'Story points'])
        groups = defaultdict(list)
        for x in rows:
            groups[x.get(key) or '(ว่าง)'].append(x)
        keys = [k for k in (order or []) if k in groups] + sorted(k for k in groups if k not in (order or []))
        for k in keys:
            r += 1
            ws.cell(row=r, column=1, value=k)
            ws.cell(row=r, column=2, value=len(groups[k]))
            ws.cell(row=r, column=3, value=pts(groups[k]))
        r += 1

    block('ความสำคัญ', 'priority', ['Must', 'Should', 'Could', "Won't"])
    block('สถานะ', 'status', ['Done', 'In progress', 'To do'])
    block('Epic', 'epic')
    # points per sprint and owner
    r += 1
    owners = sorted({x.get('owner') or '(ว่าง)' for x in rows})
    sprint_keys = sorted({x.get('sprint') for x in rows if x.get('sprint') and x.get('sprint') not in ('Done',)},
                         key=lambda s: (not s.startswith('S'), int(s[1:]) if s[1:].isdigit() else 0, s))
    if sprint_keys:
        header(ws, r, ['Sprint × ผู้รับผิดชอบ (story points)'] + owners)
        for s in sprint_keys:
            r += 1
            ws.cell(row=r, column=1, value=s)
            for c, o in enumerate(owners, 2):
                ws.cell(row=r, column=c, value=pts([x for x in rows if x.get('sprint') == s and (x.get('owner') or '(ว่าง)') == o]))
    if sprints is None:
        r += 2
        ws.cell(row=r, column=1, value='ยังไม่มี sprint-plan.csv: รัน bot 08-sprint-planner')


def bmc_sheet(ws, text):
    if text is None:
        return missing(ws, '03-bmc.md')
    blocks, cur, extra = {}, None, []
    for line in text.splitlines():
        if line.startswith('## '):
            cur = line[3:].strip()
            blocks[cur] = []
        elif cur and line.strip():
            blocks[cur].append(line.strip().lstrip('-* ').strip())
    body = lambda k: '\n'.join('• ' + x for x in blocks.get(k, [])) or '(ยังไม่มี)'
    ws['A1'] = 'Business Model Canvas'
    ws['A1'].font = TITLE
    for c in 'ABCDE':
        ws.column_dimensions[c].width = 30
    # classic layout: KP | KA/KR | VP | CR/CH | CS, then Cost | Revenue
    cells = [('A3:A6', 'Key Partners'), ('B3:B4', 'Key Activities'), ('B5:B6', 'Key Resources'),
             ('C3:C6', 'Value Propositions'), ('D3:D4', 'Customer Relationships'), ('D5:D6', 'Channels'),
             ('E3:E6', 'Customer Segments'), ('A8:B8', 'Cost Structure'), ('C8:E8', 'Revenue Streams')]
    for rng, key in cells:
        ws.merge_cells(rng)
        top = ws[rng.split(':')[0]]
        top.value = f'{key}\n\n{body(key)}'
        top.alignment = WRAP
        top.border = BOX
    for r in (3, 4, 5, 6):
        ws.row_dimensions[r].height = 110
    ws.row_dimensions[8].height = 140
    others = [k for k in blocks if k not in BMC_ORDER]
    r = 10
    for k in others:
        ws.cell(row=r, column=1, value=k).font = BOLD
        for x in blocks[k]:
            r += 1
            ws.cell(row=r, column=1, value=x).alignment = WRAP
            ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=5)
        r += 2


def tech_cost_sheet(ws, costs, text):
    cols = [('item', 'รายการ', 34), ('category', 'หมวด', 12), ('when', 'จ่ายเมื่อ', 12), ('cost_usd', 'USD', 10),
            ('cost_thb', 'THB', 10), ('required', 'ต้องมี', 10), ('note', 'หมายเหตุ', 50)]
    if costs is None:
        ws['A1'] = 'ยังไม่มีไฟล์ 04-costs.csv'
        ws['A1'].font = BOLD
        r = 3
    else:
        table_sheet(ws, costs, cols, '04-costs.csv')
        r = len(costs) + 3
        header(ws, r, ['ผลรวม (ต้องมีตอนนี้)', 'one-time', 'monthly', 'yearly'])
        r += 1
        ws.cell(row=r, column=1, value='USD / THB')
        for c, when in enumerate(['one-time', 'monthly', 'yearly'], 2):
            sel = [x for x in costs if x.get('when') == when and x.get('required') == 'now']
            usd = sum(num(x.get('cost_usd')) or 0 for x in sel)
            thb = sum(num(x.get('cost_thb')) or 0 for x in sel)
            ws.cell(row=r, column=c, value=f'{usd:g} / {thb:g}')
        r += 2
    if text:
        for line in text.splitlines():
            if line.strip():
                cell = ws.cell(row=r, column=1, value=line.lstrip('#').strip() if line.startswith('#') else line)
                cell.alignment = WRAP
                if line.startswith('#'):
                    cell.font = BOLD
                ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=7)
            r += 1


def main(srcdir, xlsx):
    rows = read_csv(os.path.join(srcdir, 'backlog.csv'))
    if rows is None:
        raise SystemExit(f'no backlog.csv in {srcdir}: run bot 06-product-backlog first (planning/AGENTS.md)')
    sprints = read_csv(os.path.join(srcdir, 'sprint-plan.csv'))
    wb = Workbook()
    summary_sheet(wb.active, rows, sprints, srcdir)
    wb.active.title = 'Summary'
    backlog_sheet(wb.create_sheet('Backlog'), rows)
    table_sheet(wb.create_sheet('Sprint Plan'), sprints,
                [('sprint', 'Sprint', 8), ('start', 'เริ่ม', 12), ('end', 'จบ', 12), ('goal', 'เป้าหมาย', 50),
                 ('capacity_points', 'กำลังทีม (pt)', 12), ('committed_points', 'รับงาน (pt)', 12),
                 ('items', 'งาน', 40), ('notes', 'หมายเหตุ', 40)], 'sprint-plan.csv')
    bmc_sheet(wb.create_sheet('BMC'), read_text(os.path.join(srcdir, '03-bmc.md')))
    markdown_sheet(wb.create_sheet('Feasibility'), read_text(os.path.join(srcdir, '01-feasibility.md')), '01-feasibility.md')
    tech_cost_sheet(wb.create_sheet('Tech & Cost'), read_csv(os.path.join(srcdir, '04-costs.csv')),
                    read_text(os.path.join(srcdir, '04-tech-cost.md')))
    risks = read_csv(os.path.join(srcdir, '05-risks.csv'))
    if risks:
        risks.sort(key=lambda x: -(num(x.get('score')) or 0))
    score_fill = lambda v: ('F8CBAD' if (num(v) or 0) >= 12 else 'FFE699' if (num(v) or 0) >= 6 else 'C6E0B4') if v else None
    table_sheet(wb.create_sheet('Risks'), risks,
                [('id', 'รหัส', 7), ('risk', 'ความเสี่ยง', 44), ('category', 'หมวด', 14), ('likelihood', 'โอกาส', 8),
                 ('impact', 'ผลกระทบ', 9), ('score', 'คะแนน', 8), ('mitigation', 'วิธีลด', 44), ('owner', 'ผู้ดูแล', 10),
                 ('backlog_item', 'งานใน backlog', 30)], '05-risks.csv', fills={'score': score_fill})
    markdown_sheet(wb.create_sheet('DoD'), read_text(os.path.join(srcdir, '07-dod.md')), '07-dod.md')
    wb.save(xlsx)
    print(f'wrote {xlsx}: {len(rows)} backlog rows, sheets {wb.sheetnames}')


if __name__ == '__main__':
    args = sys.argv[1:]
    get = lambda flag, default: args[args.index(flag) + 1] if flag in args else default
    src = os.path.abspath(get('--dir', os.path.join(HERE, 'out')))
    main(src, os.path.abspath(get('--xlsx', os.path.join(src, 'Product Backlog.xlsx'))))
