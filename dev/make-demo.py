"""Tạo dữ liệu mẫu (số liệu giả) cho chế độ dùng thử: python dev/make-demo.py"""
import json
import os
import random

random.seed(7)
cats = [
    ("Lương", "Thu nhập", "Thu", 33000000), ("Thu nhập làm thêm", "Thu nhập", "Thu", 3000000), ("Thu khác", "Thu nhập", "Thu", 0),
    ("Tiền nhà", "Thiết yếu", "Chi", 5000000), ("Tiền điện", "Thiết yếu", "Chi", 900000), ("Tiền nước", "Thiết yếu", "Chi", 200000),
    ("Internet & điện thoại", "Thiết yếu", "Chi", 400000), ("Ăn uống", "Sinh hoạt", "Chi", 6000000), ("Xăng xe & đi lại", "Sinh hoạt", "Chi", 800000),
    ("Mua sắm", "Sinh hoạt", "Chi", 1500000), ("Học phí", "Giáo dục", "Chi", 3500000), ("Y tế", "Sức khỏe", "Chi", 500000),
    ("Giải trí", "Khác", "Chi", 700000), ("Hiếu hỉ & quà tặng", "Khác", "Chi", 0), ("Chi khác", "Khác", "Chi", 0),
]
members = ["Tú", "Hằng"]
methods = ["Tiền mặt", "Chuyển khoản", "Thẻ", "Ví điện tử"]
tx = []


def add(d, t, c, a, m, who, note=""):
    tx.append({"date": d, "type": t, "category": c, "amount": a, "method": m, "member": who, "note": note})


for month, last_day in (("2026-10", 31), ("2026-11", 30)):
    add(f"{month}-05", "Thu", "Lương", 18699000, "Chuyển khoản", "Tú", "Lương tháng")
    add(f"{month}-10", "Thu", "Lương", 13500000, "Chuyển khoản", "Hằng", "Lương tháng")
    add(f"{month}-20", "Thu", "Thu nhập làm thêm", 2800000, "Chuyển khoản", "Tú", "Freelance")
    add(f"{month}-01", "Chi", "Tiền nhà", 5000000, "Chuyển khoản", "Hằng")
    add(f"{month}-08", "Chi", "Học phí", 3500000, "Chuyển khoản", "Hằng", "Học phí con")
    add(f"{month}-12", "Chi", "Tiền điện", 860000 if month == "2026-11" else 920000, "Ví điện tử", "Tú")
    add(f"{month}-12", "Chi", "Tiền nước", 195000, "Ví điện tử", "Tú")
    add(f"{month}-15", "Chi", "Internet & điện thoại", 380000, "Thẻ", "Tú")
    end = 30 if month == "2026-11" else last_day
    for day in range(1, end + 1):
        d = f"{month}-{day:02d}"
        add(d, "Chi", "Ăn uống", random.choice([85000, 120000, 150000, 210000, 260000]), random.choice(["Tiền mặt", "Ví điện tử"]), random.choice(members))
        if day % 4 == 0:
            add(d, "Chi", "Xăng xe & đi lại", random.choice([70000, 80000, 100000]), "Tiền mặt", random.choice(members))
        if day % 6 == 0:
            add(d, "Chi", "Mua sắm", random.choice([150000, 320000, 450000]), random.choice(["Thẻ", "Ví điện tử"]), "Hằng")
        if day % 9 == 0:
            add(d, "Chi", "Giải trí", random.choice([180000, 250000]), "Thẻ", random.choice(members), "Cuối tuần")
    add(f"{month}-18", "Chi", "Y tế", 460000, "Tiền mặt", "Hằng", "Khám bệnh & thuốc")

tx.sort(key=lambda t: t["date"])
for i, t in enumerate(tx):
    t["row"] = i + 2

data = {
    "fetchedAt": "2026-11-30T12:00:00.000Z",
    "spreadsheetUrl": "https://docs.google.com/spreadsheets/",
    "transactions": tx,
    "categories": [{"name": n, "group": g, "type": t, "budget": b} for n, g, t, b in cats],
    "methods": methods,
    "members": members,
    "groups": ["Thiết yếu", "Sinh hoạt", "Giáo dục", "Sức khỏe", "Khác"],
}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo-data.json")
json.dump(data, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(tx), "giao dịch ->", out)
