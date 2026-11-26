#!/usr/bin/env python3
"""Chuyển dữ liệu khối (#du-lieu) trong các artifact nhà 3D thành mẫu dự án Xưởng Bản Vẽ 3D.

Cách dùng:
  python3 -I tools/extract_templates.py <file-artifact.html> <ten-mau> <file-ra.json>

Toạ độ bản vẽ gốc: x Đông, y Nam, z cao  ->  toạ độ three.js: X = x, Y = z, Z = y.
"""
import json, re, sys

MATERIALS = {
    "wall":       {"n": "Tường trát",            "c": "#F6F2EA", "r": 0.92},
    "roof":       {"n": "Mái",                   "c": "#5B6066", "r": 0.8},
    "accent":     {"n": "Cửa chính",             "c": "#8A6A42", "r": 0.6},
    "wood":       {"n": "Gỗ khung, lam",         "c": "#9A6D43", "r": 0.6},
    "furWood":    {"n": "Đồ gỗ nội thất",        "c": "#8F6A45", "r": 0.6},
    "glass":      {"n": "Kính",                  "c": "#A7C4CC", "r": 0.1, "o": 0.32, "mt": 0.1},
    "glassR":     {"n": "Kính phản quang",       "c": "#8FB2BD", "r": 0.08, "o": 0.4, "mt": 0.2},
    "clad":       {"n": "Ốp gỗ ngoài trời",      "c": "#7A5638", "r": 0.65},
    "ledge":      {"n": "Gờ đá",                 "c": "#B9AE9B", "r": 0.85},
    "metal":      {"n": "Kim loại sơn đen",      "c": "#26272A", "r": 0.4, "mt": 0.6},
    "floorWood":  {"n": "Sàn gỗ",                "c": "#B08C66", "r": 0.7},
    "floorTile":  {"n": "Sàn gạch",              "c": "#CFD0CA", "r": 0.6},
    "floorStone": {"n": "Sàn đá",                "c": "#B5AFA4", "r": 0.75},
    "tatami":     {"n": "Chiếu tatami",          "c": "#B3AB78", "r": 0.9},
    "moss":       {"n": "Rêu",                   "c": "#66763F", "r": 1.0},
    "deck":       {"n": "Sàn gỗ ngoài trời",     "c": "#7D6048", "r": 0.8},
    "stone":      {"n": "Đá",                    "c": "#7F7B73", "r": 0.9},
    "coping":     {"n": "Gờ hồ bơi",             "c": "#C4BEB1", "r": 0.8},
    "paving":     {"n": "Lát sân",               "c": "#A9A398", "r": 0.9},
    "fur":        {"n": "Nội thất bọc vải",      "c": "#DDD8CC", "r": 0.95},
    "car":        {"n": "Ô tô",                  "c": "#4A525A", "r": 0.35, "mt": 0.5},
    "concrete":   {"n": "Bê tông",               "c": "#6C8480", "r": 0.9},
    "liner":      {"n": "Lót hồ",                "c": "#272C2A", "r": 0.8},
    "gravel":     {"n": "Sỏi",                   "c": "#9A927F", "r": 1.0},
    "green":      {"n": "Cây xanh",              "c": "#536B3A", "r": 1.0},
    "hedge":      {"n": "Hàng rào cây",          "c": "#3F5A2E", "r": 1.0},
    "water":      {"n": "Nước",                  "c": "#3E7D88", "r": 0.05, "o": 0.72},
    "lamp":       {"n": "Đèn",                   "c": "#FFF4DC", "r": 0.5, "e": 1},
    "leafRed":    {"n": "Lá đỏ",                 "c": "#A2462A", "r": 1.0},
    "trunk":      {"n": "Thân cây",              "c": "#6B4F3A", "r": 0.9},
}
ROLE_NAME = {
    "wall": "Tường", "wood": "Khung gỗ", "glass": "Kính", "glassR": "Kính", "furWood": "Đồ gỗ",
    "fur": "Nội thất", "roof": "Mái", "clad": "Ốp gỗ", "metal": "Kim loại", "floorWood": "Sàn gỗ",
    "floorTile": "Sàn gạch", "floorStone": "Sàn đá", "stone": "Đá", "lamp": "Đèn", "green": "Cây xanh",
    "ledge": "Gờ", "deck": "Sàn hiên", "concrete": "Bê tông", "liner": "Lót hồ", "gravel": "Sỏi",
    "tatami": "Tatami", "car": "Ô tô", "paving": "Lát sân", "hedge": "Hàng rào cây", "moss": "Rêu",
    "accent": "Cửa chính", "water": "Nước", "coping": "Gờ hồ",
}
CATEGORY = [
    ("Tường", {"wall", "clad", "ledge", "concrete", "liner", "coping"}),
    ("Cửa, kính & khung gỗ", {"glass", "glassR", "wood", "accent", "metal"}),
    ("Sàn", {"floorWood", "floorTile", "floorStone", "deck", "tatami", "moss", "paving", "gravel", "stone"}),
    ("Mái", {"roof"}),
    ("Nội thất", {"fur", "furWood", "car"}),
    ("Đèn", {"lamp"}),
    ("Cây xanh & nước", {"green", "hedge", "water"}),
]
GROUP_NAME = {"t1": "Tầng 1", "t2": "Tầng 2", "t3": "Tầng 3", "t4": "Tầng 4", "t5": "Tầng 5",
              "roof": "Mái", "nbh": "Nhà bên hồ", "site": "Sân vườn", "house": "Ghi chú chung"}
GROUP_ORDER = ["t1", "t2", "t3", "t4", "t5", "roof", "nbh", "site", "house"]


def r(v, d=4):
    v = round(v, d)
    return 0 if v == 0 else (int(v) if v == int(v) else v)


def box_node(role, x0, y0, z0, x1, y1, z1):
    # toạ độ bản vẽ -> three: (x, z, y)
    return {"k": "box", "n": ROLE_NAME.get(role, role), "m": role if role in MATERIALS else "wall",
            "_p": [(x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2],
            "s": [r(abs(x1 - x0)), r(abs(z1 - z0)), r(abs(y1 - y0))],
            "_min": [min(x0, x1), min(z0, z1), min(y0, y1)], "_max": [max(x0, x1), max(z0, z1), max(y0, y1)]}


def leaf(kind, name, mat, center, size):
    cx, cy, cz = center
    sx, sy, sz = size
    return {"k": kind, "n": name, "m": mat, "_p": [cx, cy, cz], "s": [r(sx), r(sy), r(sz)],
            "_min": [cx - sx / 2, cy - sy / 2, cz - sz / 2], "_max": [cx + sx / 2, cy + sy / 2, cz + sz / 2]}


def tree_node(x, y, z, rad, h, color):
    trunk_h = h * 0.55
    crown = "green" if color.lower() in ("#5d7a3e", "#536b3a") else "leafRed"
    return group("Cây", [
        leaf("cyl", "Thân cây", "trunk", (x, z + trunk_h / 2, y), (0.16, trunk_h, 0.16)),
        leaf("sphere", "Tán cây", crown, (x, z + h - rad, y), (rad * 2, rad * 2, rad * 2)),
    ])


def group(name, children):
    return {"k": "group", "n": name, "c": children}


def finalize(node, parent_abs=(0.0, 0.0, 0.0)):
    """Đặt gốc mỗi nhóm ở tâm-đáy của nội dung; toạ độ con tính tương đối với cha."""
    if node["k"] == "group":
        mins, maxs = [], []
        for ch in node["c"]:
            _collect(ch, mins, maxs)
        lo = [min(m[i] for m in mins) for i in range(3)]
        hi = [max(m[i] for m in maxs) for i in range(3)]
        pivot = ((lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2)
        node["p"] = [r(pivot[i] - parent_abs[i]) for i in range(3)]
        node["c"] = [finalize(ch, pivot) for ch in node["c"]]
    else:
        node["p"] = [r(node["_p"][i] - parent_abs[i]) for i in range(3)]
    for key in ("_p", "_min", "_max"):
        node.pop(key, None)
    return node


def _collect(node, mins, maxs):
    if node["k"] == "group":
        for ch in node["c"]:
            _collect(ch, mins, maxs)
    else:
        mins.append(node["_min"])
        maxs.append(node["_max"])


def main(src, name, out):
    html = open(src, encoding="utf8").read()
    m = re.search(r'<script type="application/json" id="du-lieu">(.*?)</script>', html, re.S)
    data = json.loads(m.group(1))
    buckets = {}  # group -> category -> [nodes]

    def put(g, cat, node):
        buckets.setdefault(g, {}).setdefault(cat, []).append(node)

    for g, role, x0, y0, z0, x1, y1, z1 in data["boxes"]:
        cat = next((c for c, roles in CATEGORY if role in roles), "Khác")
        put(g, cat, box_node(role, x0, y0, z0, x1, y1, z1))
    for t in data.get("trees", []):
        g, x, y, z, rad, h, color = t[:7]
        put(g, "Cây xanh & nước", tree_node(x, y, z, rad, h, color))
    for b in data.get("bushes", []):
        g, x, y, z, rad = b[:5]
        put(g, "Cây xanh & nước", leaf("sphere", "Bụi cây", "hedge", (x, z + rad * 0.6, y), (rad * 2, rad * 1.4, rad * 2)))
    if data.get("swim"):
        pts = data.get("regen", []) + [[data["swim"][0], data["swim"][1]], [data["swim"][2], data["swim"][3]]]
        pts += data.get("pond", [])
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        put("site", "Cây xanh & nước", box_node("water", min(xs), min(ys), -0.12, max(xs), max(ys), -0.08))
        buckets["site"]["Cây xanh & nước"][-1]["n"] = "Mặt nước hồ"
    labels = {}
    for lb in data.get("labels", []):
        g, text, x, y, z = lb[:5]
        labels.setdefault(g, []).append({"k": "label", "n": text, "t": text, "_p": [x, z, y], "_min": [x, z, y], "_max": [x, z, y]})

    nodes = []
    keys = [k for k in GROUP_ORDER if k in buckets or k in labels] + [k for k in buckets if k not in GROUP_ORDER]
    for g in keys:
        cats = buckets.get(g, {})
        children = [group(c, cats[c]) for c, _ in CATEGORY + [("Khác", set())] if c in cats]
        if g in labels:
            children.append(group("Tên phòng", labels[g]))
        if children:
            nodes.append(finalize(group(GROUP_NAME.get(g, g), children)))

    used = set()
    def walk(n):
        if n.get("m"): used.add(n["m"])
        for ch in n.get("c", []): walk(ch)
    for n in nodes: walk(n)
    mats = {k: v for k, v in MATERIALS.items() if k in used}
    doc = {"format": "xuong3d", "version": 1, "name": name, "units": "m",
           "source": "Chuyển từ artifact " + name, "materials": mats, "nodes": nodes}
    with open(out, "w", encoding="utf8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    count = sum(1 for _ in _iter(nodes))
    print(f"{out}: {count} nút, {len(mats)} vật liệu")


def _iter(nodes):
    for n in nodes:
        yield n
        yield from _iter(n.get("c", []))


if __name__ == "__main__":
    main(*sys.argv[1:4])
