import sys
import os
import datetime
import openpyxl
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side

# Define file paths
FILE_1_PATH = r"d:\code\scjd\生产完成订单进度计划表.xlsx"
FILE_2_PATH = r"d:\code\scjd\生产进度自动分析表---甘特图1.xlsx"

def parse_int(val):
    if val is None or str(val).strip() in ("", "-", "None"):
        return None
    try:
        return int(float(str(val).strip()))
    except ValueError:
        return None

def parse_date(val):
    if isinstance(val, (datetime.datetime, datetime.date)):
        return val.strftime("%Y-%m-%d")
    if isinstance(val, str) and val.strip() not in ("", "-"):
        try:
            # Try ISO formats
            return datetime.datetime.strptime(val.strip().split(" ")[0], "%Y-%m-%d").date().strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None

def to_date_obj(val):
    if not val or val == "-":
        return None
    if isinstance(val, (datetime.datetime, datetime.date)):
        return val
    try:
        return datetime.datetime.strptime(val, "%Y-%m-%d").date()
    except ValueError:
        return None

def excel_serial_to_date(serial):
    if not isinstance(serial, (int, float)):
        return parse_date(serial)
    # Excel serial dates start from Dec 30, 1899 due to 1900 leap year bug
    base_date = datetime.date(1899, 12, 30)
    res = base_date + datetime.timedelta(days=serial)
    return res.strftime("%Y-%m-%d")

# Process mapping from spec to name
SPEC_TO_NAME = {
    "021": "SPDT",
    "220": "DPDT",
    "031": "SP3T",
    "041": "SP4T",
    "061": "SP6T",
    "081": "SP8T",
    "101": "SP10T"
}

def derive_product_name(spec):
    if not spec:
        return "Unknown"
    for code, name in SPEC_TO_NAME.items():
        if code in spec:
            return name
    return spec

class ExcelHandler:
    def __init__(self):
        pass

    def load_process_metadata(self):
        """Loads process dictionary from 日报表登记 Row 3-7"""
        wb = openpyxl.load_workbook(FILE_2_PATH, data_only=True)
        ws = wb["日报表登记"]
        
        # Row 3 is process index/label (1 to 12)
        # Row 4 is process code (工序1, 工序2, ... 包装)
        # Row 5 is component name (腔体组件, 针板组件, ... 复测)
        # Row 6 is person in charge (李四, 赵分, ... 王天)
        # Row 7 is progress level (1, 1, 2...)
        
        metadata = []
        # Columns start from D (4) to O (15) for the 12 processes
        for col in range(4, 16):
            proc_code = ws.cell(row=4, column=col).value
            comp_name = ws.cell(row=5, column=col).value
            pic = ws.cell(row=6, column=col).value
            level = ws.cell(row=7, column=col).value
            
            if proc_code:
                metadata.append({
                    "code": str(proc_code).strip(),
                    "name": str(comp_name).strip() if comp_name else "",
                    "pic": str(pic).strip() if pic else "",
                    "level": int(level) if level is not None else 1
                })
        return metadata

    def load_orders(self):
        """Loads all orders and their 7 sub-processes from File 1"""
        wb = openpyxl.load_workbook(FILE_1_PATH, data_only=True)
        ws = wb["订单进度计划表"]
        
        orders = []
        row = 18
        while row <= ws.max_row:
            no = ws.cell(row=row, column=4).value
            order_no = ws.cell(row=row, column=5).value
            customer = ws.cell(row=row, column=6).value
            spec = ws.cell(row=row, column=7).value
            
            # Check if this row is a valid order (either active order or placeholder)
            if no is not None and isinstance(no, int):
                # Check if it's a placeholder (order_no is None, 0 or '-')
                is_placeholder = order_no in (None, 0, "-") or not spec or spec == "-"
                
                if not is_placeholder:
                    # Read order header details
                    qty = parse_int(ws.cell(row=row, column=8).value)
                    order_date = parse_date(ws.cell(row=row, column=9).value)
                    delivery_date = parse_date(ws.cell(row=row, column=10).value)
                    cycle = parse_int(ws.cell(row=row, column=11).value)
                    total_days = parse_int(ws.cell(row=row, column=12).value)
                    status = ws.cell(row=row, column=13).value
                    
                    processes = []
                    # Read 7 processes (rows row to row+6)
                    for r in range(row, row + 7):
                        proc_name = ws.cell(row=r, column=14).value
                        proc_status = ws.cell(row=r, column=15).value
                        plan_start = parse_date(ws.cell(row=r, column=16).value)
                        plan_end = parse_date(ws.cell(row=r, column=17).value)
                        plan_days = parse_int(ws.cell(row=r, column=18).value)
                        actual_start = parse_date(ws.cell(row=r, column=19).value)
                        actual_end = parse_date(ws.cell(row=r, column=20).value)
                        actual_days = parse_int(ws.cell(row=r, column=21).value)
                        
                        processes.append({
                            "name": proc_name,
                            "status": proc_status,
                            "plan_start": plan_start,
                            "plan_end": plan_end,
                            "plan_days": plan_days,
                            "actual_start": actual_start,
                            "actual_end": actual_end,
                            "actual_days": actual_days
                        })
                    
                    orders.append({
                        "no": no,
                        "order_no": order_no,
                        "customer": customer,
                        "spec": spec,
                        "product_name": derive_product_name(spec),
                        "qty": qty,
                        "order_date": order_date,
                        "delivery_date": delivery_date,
                        "cycle": cycle,
                        "total_days": total_days,
                        "status": status,
                        "excel_row": row,
                        "processes": processes
                    })
                
                row += 7  # Step to next order block
            else:
                row += 1
                
        return orders

    def load_logs(self):
        """Loads all daily logs from File 2"""
        wb = openpyxl.load_workbook(FILE_2_PATH, data_only=True)
        ws = wb["日报表登记"]
        
        # We need the process metadata to match process code to component name
        meta = self.load_process_metadata()
        code_to_name = {m["code"]: m["name"] for m in meta}
        
        logs = []
        # Daily logs start from row 10
        for r in range(10, ws.max_row + 1):
            log_no = ws.cell(row=r, column=3).value
            if log_no is None:
                continue
                
            raw_date = ws.cell(row=r, column=4).value
            # Dates in Excel can sometimes be integers (serial date) or datetime
            if isinstance(raw_date, (int, float)):
                date_str = excel_serial_to_date(raw_date)
            else:
                date_str = parse_date(raw_date)
                
            month = ws.cell(row=r, column=5).value
            customer = ws.cell(row=r, column=6).value
            order_no = parse_int(ws.cell(row=r, column=7).value)
            product_code = ws.cell(row=r, column=8).value
            product_name = ws.cell(row=r, column=9).value
            process_code = ws.cell(row=r, column=10).value
            pic = ws.cell(row=r, column=11).value
            component = ws.cell(row=r, column=12).value
            qty = parse_int(ws.cell(row=r, column=13).value)
            chief_pic = ws.cell(row=r, column=14).value
            remark = ws.cell(row=r, column=15).value
            
            if order_no is not None and product_code:
                logs.append({
                    "id": log_no,
                    "date": date_str,
                    "month": month,
                    "customer": customer,
                    "order_no": order_no,
                    "product_code": product_code,
                    "product_name": product_name,
                    "process_code": process_code,
                    "process_name": code_to_name.get(process_code, component),
                    "pic": pic,
                    "qty": qty,
                    "chief_pic": chief_pic,
                    "remark": remark
                })
                
        return logs

    def save_order(self, data):
        """Creates or updates an order in both File 1 and File 2"""
        # Save to File 1 (生产计划表)
        wb1 = openpyxl.load_workbook(FILE_1_PATH, data_only=False)
        ws1 = wb1["订单进度计划表"]
        
        # Check if we are updating an existing order or creating a new one
        row = data.get("excel_row")
        
        if not row:
            # Find the first placeholder row in File 1
            # Search for a row where Col 4 is not None (has a NO) but Col 5 (订单号) is empty/None
            for r in range(18, 500, 7):
                no_val = ws1.cell(row=r, column=4).value
                order_no_val = ws1.cell(row=r, column=5).value
                if no_val is not None:
                    if order_no_val in (None, 0, "-"):
                        row = r
                        break
                else:
                    # If we reached the end of configured rows, append 7 rows copying styles
                    row = r
                    self._create_new_order_block(ws1, row, no_val or (row-18)//7 + 1)
                    break
        
        # 1. Update the order header (row)
        ws1.cell(row=row, column=5, value=data["order_no"])
        ws1.cell(row=row, column=6, value=data["customer"])
        ws1.cell(row=row, column=7, value=data["spec"])
        ws1.cell(row=row, column=8, value=data["qty"])
        ws1.cell(row=row, column=9, value=to_date_obj(data["order_date"]))
        ws1.cell(row=row, column=10, value=to_date_obj(data["delivery_date"]))
        
        # Formulas for Cycle, Total Days
        ws1.cell(row=row, column=11, value=f'=IF(J{row}="","-",J{row}-I{row}+1)')
        ws1.cell(row=row, column=12, value=f'=SUM(R{row}:R{row+6})')
        ws1.cell(row=row, column=13, value=data.get("status", "未开始"))
        
        # 2. Update the 7 processes
        processes = data.get("processes", [])
        default_procs = ["备料", "装配", "调试", "封胶", "老化", "检测", "打包"]
        
        for idx, proc_name in enumerate(default_procs):
            r = row + idx
            # If the process was provided in details
            proc_detail = next((p for p in processes if p["name"] == proc_name), {})
            
            ws1.cell(row=r, column=14, value=proc_name)
            
            # Write formulas for completion status and days
            ws1.cell(row=r, column=15, value=f'=IF(N{r}="","-",IF(T{r}<>"","完成",IF(S{r}<>"","进行中","未开始")))')
            ws1.cell(row=r, column=18, value=f'=IF(Q{r}="","-",Q{r}-P{r}+1)')
            ws1.cell(row=r, column=21, value=f'=IF(T{r}="","-",T{r}-S{r}+1)')
            
            # Dates
            ws1.cell(row=r, column=16, value=to_date_obj(proc_detail.get("plan_start")))
            ws1.cell(row=r, column=17, value=to_date_obj(proc_detail.get("plan_end")))
            ws1.cell(row=r, column=19, value=to_date_obj(proc_detail.get("actual_start")))
            ws1.cell(row=r, column=20, value=to_date_obj(proc_detail.get("actual_end")))
            
        wb1.save(FILE_1_PATH)
        
        # Save to File 2 (生产分析表)
        wb2 = openpyxl.load_workbook(FILE_2_PATH, data_only=False)
        ws2 = wb2["生产进度分析表"]
        
        # Look for existing order by Order No & Product Code (货号)
        r2 = None
        for r in range(10, 500):
            no_val = ws2.cell(row=r, column=2).value
            ord_no = ws2.cell(row=r, column=4).value
            prod_c = ws2.cell(row=r, column=5).value
            
            if no_val is None and ord_no is None:
                # End of list, or placeholder
                r2 = r
                break
            if ord_no == data["order_no"] and prod_c == data["spec"]:
                r2 = r
                break
                
        if r2:
            no_val = ws2.cell(row=r2, column=2).value
            if no_val is None:
                ws2.cell(row=r2, column=2, value=r2 - 9)
                # Copy formulas for Gantt columns in File 2
                self._setup_file2_formulas(ws2, r2)
                
            ws2.cell(row=r2, column=3, value=data["customer"])
            ws2.cell(row=r2, column=4, value=data["order_no"])
            ws2.cell(row=r2, column=5, value=data["spec"])
            ws2.cell(row=r2, column=6, value=derive_product_name(data["spec"]))
            ws2.cell(row=r2, column=7, value=data["qty"])
            ws2.cell(row=r2, column=8, value=to_date_obj(data.get("order_date")))
            ws2.cell(row=r2, column=9, value=to_date_obj(data.get("delivery_date")))
            
            # Gantt calculations
            ws2.cell(row=r2, column=10, value=f'=IF(H{r2}="","",I{r2}-H{r2}+1)')
            ws2.cell(row=r2, column=11, value=f'=IF(H{r2}="","",IF(IF(TODAY()>H{r2},(TODAY()-H{r2}+1)/J{r2},0)>100%,100%,IF(TODAY()>H{r2},(TODAY()-H{r2}+1)/J{r2},0)))')
            ws2.cell(row=r2, column=12, value=f'=IF(I{r2}="","",IF(H{r2}>TODAY(),J{r2},IF(TODAY()<I{r2},I{r2}-TODAY(),0)))')
            ws2.cell(row=r2, column=13, value=f'=INDEX(O{r2}:AT{r2},MATCH(TODAY(),$O$9:$AT$9,0))')
            ws2.cell(row=r2, column=14, value=f'=IF(L{r2}="","",IF(L{r2}=0,"已完成",IF(M{r2}="","未开始","在生产")))')
            
            wb2.save(FILE_2_PATH)

    def save_log(self, data):
        """Creates or updates a daily log entry in File 2, and updates process actual dates in File 1"""
        wb = openpyxl.load_workbook(FILE_2_PATH, data_only=False)
        ws = wb["日报表登记"]
        
        # Load process metadata to get chief_pic and default names
        meta = self.load_process_metadata()
        proc_info = next((m for m in meta if m["code"] == data["process_code"]), None)
        
        log_id = data.get("id")
        row = None
        
        if log_id:
            # Find row by ID (Col 3)
            for r in range(10, ws.max_row + 1):
                if ws.cell(row=r, column=3).value == log_id:
                    row = r
                    break
        else:
            # Find first empty row (Col 3 is empty)
            for r in range(10, 10000):
                if ws.cell(row=r, column=3).value is None:
                    row = r
                    log_id = r - 9
                    break
                    
        if row:
            ws.cell(row=row, column=3, value=log_id)
            ws.cell(row=row, column=4, value=to_date_obj(data["date"]))
            
            # Format month (e.g. 2026-05-20 -> "5月")
            dt = to_date_obj(data["date"])
            month_str = f"{dt.month}月" if dt else ""
            ws.cell(row=row, column=5, value=month_str)
            
            ws.cell(row=row, column=6, value=data["customer"])
            ws.cell(row=row, column=7, value=int(data["order_no"]))
            ws.cell(row=row, column=8, value=data["product_code"])
            ws.cell(row=row, column=9, value=data.get("product_name", derive_product_name(data["product_code"])))
            ws.cell(row=row, column=10, value=data["process_code"])
            ws.cell(row=row, column=11, value=data.get("pic", proc_info["pic"] if proc_info else ""))
            ws.cell(row=row, column=12, value=data.get("process_name", proc_info["name"] if proc_info else ""))
            ws.cell(row=row, column=13, value=int(data["qty"]))
            ws.cell(row=row, column=14, value=proc_info["name"] if proc_info else "")
            ws.cell(row=row, column=15, value=data.get("remark", ""))
            
            wb.save(FILE_2_PATH)
            
            # Automatically update the actual dates in File 1 based on logs
            self.auto_update_actual_dates(int(data["order_no"]), data["product_code"])
            
            return log_id
        return None

    def delete_log(self, log_id):
        """Deletes a log entry from File 2"""
        wb = openpyxl.load_workbook(FILE_2_PATH, data_only=False)
        ws = wb["日报表登记"]
        
        row_to_delete = None
        for r in range(10, ws.max_row + 1):
            if ws.cell(row=r, column=3).value == log_id:
                row_to_delete = r
                break
                
        if row_to_delete:
            # Shift remaining rows up or just clear the row content
            # To avoid breaking formula links, clearing is safer unless we shift indexes.
            # Let's clear the cells in that row
            for col in range(3, 16):
                ws.cell(row=row_to_delete, column=col, value=None)
            
            # Re-sort/shift rows to avoid gaps
            # For simplicity, we delete the row and update subsequent IDs
            ws.delete_rows(row_to_delete)
            
            # Recalculate IDs for all subsequent rows
            for r in range(row_to_delete, ws.max_row + 1):
                if ws.cell(row=r, column=4).value is not None: # has date
                    ws.cell(row=r, column=3, value=r - 9)
                    
            wb.save(FILE_2_PATH)
            return True
        return False

    def auto_update_actual_dates(self, order_no, product_code):
        """Scans daily logs and updates the actual start/end dates of major processes in File 1"""
        # Load all logs for this order & product code
        logs = self.load_logs()
        filtered_logs = [l for l in logs if l["order_no"] == order_no and l["product_code"] == product_code]
        if not filtered_logs:
            return
            
        # Map sub-processes (工序1 to 工序11, 包装) to the 7 major processes
        # Mapping logic:
        # 工序1 -> 备料
        # 工序2, 工序3, 工序4, 工序5, 工序6, 工序7, 工序8 -> 装配
        # 工序9 -> 调试
        # 工序11 -> 封胶 (打胶)
        # 工序10 -> 老化 & 检测? Let's check:
        # Let's look at the names:
        # 工序1 = 腔体组件 (备料)
        # 工序2-8 = Assembly steps (装配)
        # 工序9 = 电路焊接 (调试)
        # 工序10 = 初测 (检测)
        # 工序11 = 打胶 (封胶)
        # 包装 = 复测 (打包 / 老化?)
        # Let's check how the logs were registered earlier.
        # Order 100 DPDT (TF220-1S18230) has actuals:
        # 装配: start 5/21, end 5/23 (logs: 工序2-6)
        # 调试: start 5/24, end 5/25 (logs: 工序2-6? Wait, let's check logs for order 100 DPDT)
        # Let's write a simple rule:
        # 备料: logs of 工序1
        # 装配: logs of 工序2 to 工序8
        # 调试: logs of 工序9
        # 封胶: logs of 工序11 (打胶)
        # 检测: logs of 工序10 (初测)
        # 老化: logs of 工序10 or 12? Since 老化 has no direct sub-process, we can sync it with 调试/封胶
        # 打包: logs of 包装 (复测)
        
        proc_mapping = {
            "工序1": "备料",
            "工序2": "装配",
            "工序3": "装配",
            "工序4": "装配",
            "工序5": "装配",
            "工序6": "装配",
            "工序7": "装配",
            "工序8": "装配",
            "工序9": "调试",
            "工序11": "封胶",
            "工序10": "检测",
            "包装": "打包"
        }
        
        # Group log dates by major process
        proc_dates = {}
        for log in filtered_logs:
            p_code = log["process_code"]
            major_proc = proc_mapping.get(p_code)
            if major_proc:
                log_date = datetime.datetime.strptime(log["date"], "%Y-%m-%d").date()
                if major_proc not in proc_dates:
                    proc_dates[major_proc] = []
                proc_dates[major_proc].append(log_date)
                
        # Now update File 1
        wb1 = openpyxl.load_workbook(FILE_1_PATH, data_only=False)
        ws1 = wb1["订单进度计划表"]
        
        # Find order row in File 1
        order_row = None
        for r in range(18, ws1.max_row + 1, 7):
            ord_no = ws1.cell(row=r, column=5).value
            spec = ws1.cell(row=r, column=7).value
            if ord_no == order_no and spec == product_code:
                order_row = r
                break
                
        if order_row:
            # Update each process in the block
            for idx in range(7):
                r = order_row + idx
                proc_name = ws1.cell(row=r, column=14).value
                dates = proc_dates.get(proc_name)
                
                if dates:
                    # Actual Start is the minimum date, Actual End is the maximum date
                    min_date = min(dates)
                    max_date = max(dates)
                    
                    # If only 1 log exists and process is ongoing, we set actual start.
                    # In our case, we can set actual start and end. If start == end, actual days = 1.
                    ws1.cell(row=r, column=19, value=min_date)
                    ws1.cell(row=r, column=20, value=max_date)
                    
            wb1.save(FILE_1_PATH)

    def _create_new_order_block(self, ws, row, no):
        """Creates a styled block of 7 rows for a new order in File 1"""
        # Set NO (column 4)
        ws.cell(row=row, column=4, value=no)
        
        # Apply basic thin border and styles (we copy them from row 18)
        thin = Side(border_style="thin", color="D0D0D0")
        border = Border(left=thin, right=thin, top=thin, bottom=thin)
        align_center = Alignment(horizontal="center", vertical="center")
        
        # Configure the 7 rows
        for r in range(row, row + 7):
            for col in range(4, 22):
                cell = ws.cell(row=r, column=col)
                cell.border = border
                cell.alignment = align_center
                
            # Merge cell ranges for order header info across 7 rows (Columns D, E, F, G, H, I, J, K, L, M)
            # Column 4 to 13
        for col in range(4, 14):
            ws.merge_cells(start_row=row, start_column=col, end_row=row + 6, end_column=col)

    def _setup_file2_formulas(self, ws, row):
        """Applies Gantt formulas to columns 15 to 46 in File 2 for automated Gantt drawing"""
        for col in range(15, 47):
            col_letter = openpyxl.utils.get_column_letter(col)
            # Formula maps to header row 9 date and E{row} product code
            formula = f'=_xlfn.XLOOKUP({col_letter}$9&$E{row},日报表登记!$D$10:$D$9976&日报表登记!$H$10:$H$9976,日报表登记!$J$10:$J$9976,"")'
            ws.cell(row=row, column=col, value=formula)
