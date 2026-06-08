import os
import datetime
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from typing import List, Optional
from excel_handler import ExcelHandler

app = FastAPI(title="生产进度管理系统 API")

# Enable CORS for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

handler = ExcelHandler()

# Pydantic Schemas
class ProcessPlanSchema(BaseModel):
    name: Optional[str] = None
    status: Optional[str] = None
    plan_start: Optional[str] = None
    plan_end: Optional[str] = None
    plan_days: Optional[int] = None
    actual_start: Optional[str] = None
    actual_end: Optional[str] = None
    actual_days: Optional[int] = None

class OrderSchema(BaseModel):
    no: Optional[int] = None
    order_no: Optional[int] = None
    customer: Optional[str] = None
    spec: Optional[str] = None
    qty: Optional[int] = None
    order_date: Optional[str] = None
    delivery_date: Optional[str] = None
    status: Optional[str] = "未开始"
    excel_row: Optional[int] = None
    processes: List[ProcessPlanSchema] = []

class DailyLogSchema(BaseModel):
    id: Optional[int] = None
    date: str
    customer: str
    order_no: int
    product_code: str
    process_code: str
    qty: int
    pic: Optional[str] = ""
    remark: Optional[str] = ""

# API Endpoints
@app.get("/api/metadata")
def get_metadata():
    """Returns processes list and default persons in charge"""
    try:
        return handler.load_process_metadata()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/orders", response_model=List[OrderSchema])
def get_orders():
    """Loads all active orders"""
    try:
        return handler.load_orders()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/orders")
def create_order(order: OrderSchema):
    """Creates a new order"""
    try:
        handler.save_order(order.model_dump())
        return {"status": "success", "message": "Order created successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.put("/api/orders/{excel_row}")
def update_order(excel_row: int, order: OrderSchema):
    """Updates an existing order"""
    try:
        order_data = order.model_dump()
        order_data["excel_row"] = excel_row
        handler.save_order(order_data)
        return {"status": "success", "message": "Order updated successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/logs")
def get_logs():
    """Loads all daily logs"""
    try:
        return handler.load_logs()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/logs")
def create_log(log: DailyLogSchema):
    """Adds a new daily log"""
    try:
        log_id = handler.save_log(log.model_dump())
        return {"status": "success", "message": "Daily log registered successfully", "id": log_id}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.put("/api/logs/{log_id}")
def update_log(log_id: int, log: DailyLogSchema):
    """Updates an existing daily log"""
    try:
        log_data = log.model_dump()
        log_data["id"] = log_id
        handler.save_log(log_data)
        return {"status": "success", "message": "Daily log updated successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/api/logs/{log_id}")
def delete_log(log_id: int):
    """Deletes a daily log"""
    try:
        res = handler.delete_log(log_id)
        if res:
            return {"status": "success", "message": "Daily log deleted successfully"}
        raise HTTPException(status_code=404, detail="Log entry not found")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/dashboard")
def get_dashboard_stats():
    """Returns aggregate stats and charts data"""
    try:
        orders = handler.load_orders()
        logs = handler.load_logs()
        
        # 1. KPI Stats
        total_orders = len(orders)
        completed_orders = sum(1 for o in orders if o["status"] == "已完成")
        ongoing_orders = sum(1 for o in orders if o["status"] == "进行中")
        not_started = sum(1 for o in orders if o["status"] in ("未开始", None, "-"))
        
        # Identify delayed orders (plan_end expired, but actual_end is missing)
        today_str = datetime.date.today().strftime("%Y-%m-%d")
        delayed_orders = 0
        for o in orders:
            is_delayed = False
            for p in o["processes"]:
                if p["plan_end"] and not p["actual_end"]:
                    if p["plan_end"] < today_str:
                        is_delayed = True
                        break
            if is_delayed:
                delayed_orders += 1

        # Today's production volume
        today_vol = sum(log["qty"] for log in logs if log["date"] == today_str)
        # This month's production volume
        current_month = datetime.date.today().strftime("%m月")
        month_vol = sum(log["qty"] for log in logs if log.get("month") == current_month)

        # 2. Process Completion Analysis
        # Count how many orders completed each process
        proc_stats = {
            "备料": {"completed": 0, "total": total_orders},
            "装配": {"completed": 0, "total": total_orders},
            "调试": {"completed": 0, "total": total_orders},
            "封胶": {"completed": 0, "total": total_orders},
            "老化": {"completed": 0, "total": total_orders},
            "检测": {"completed": 0, "total": total_orders},
            "打包": {"completed": 0, "total": total_orders}
        }
        for o in orders:
            for p in o["processes"]:
                name = p["name"]
                if name in proc_stats:
                    if p["status"] == "完成":
                        proc_stats[name]["completed"] += 1

        # 3. Person load analysis (completed qty by person in current month)
        pic_stats = {}
        for log in logs:
            pic = log.get("pic")
            qty = log.get("qty") or 0
            if pic:
                pic_stats[pic] = pic_stats.get(pic, 0) + qty

        # Convert pic stats to sorted list
        sorted_pic = sorted(pic_stats.items(), key=lambda x: x[1], reverse=True)
        pic_labels = [x[0] for x in sorted_pic[:10]]
        pic_values = [x[1] for x in sorted_pic[:10]]

        # 4. Recent Daily Logs
        recent_logs = sorted(logs, key=lambda x: x["date"], reverse=True)[:8]

        return {
            "kpi": {
                "total_orders": total_orders,
                "completed_orders": completed_orders,
                "ongoing_orders": ongoing_orders,
                "not_started": not_started,
                "delayed_orders": delayed_orders,
                "today_volume": today_vol,
                "month_volume": month_vol
            },
            "process_completion": proc_stats,
            "personnel_performance": {
                "labels": pic_labels,
                "values": pic_values
            },
            "recent_logs": recent_logs
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Host Frontend Static files
frontend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "../frontend"))
if os.path.exists(frontend_dir):
    app.mount("/", StaticFiles(directory=frontend_dir, html=True), name="frontend")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
