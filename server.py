from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import asyncio
import json

app = FastAPI(title="DevOpsAudit WebSocket Relay")

# Allow CORS so the local frontend can communicate with the backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ConnectionManager:
    def __init__(self):
        self.active_connections: list[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: dict):
        for connection in self.active_connections:
            try:
                await connection.send_json(message)
            except:
                pass

manager = ConnectionManager()

class TelemetryEvent(BaseModel):
    agent: str
    log_msg: str
    status: str
    target_node: str = ""

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            # Keep connection alive
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)

@app.post("/emit")
async def emit_telemetry(event: TelemetryEvent):
    await manager.broadcast(event.model_dump())
    return {"status": "broadcasted"}

if __name__ == "__main__":
    import uvicorn
    print("[RELAY] Starting WebSocket Server on ws://127.0.0.1:8000/ws")
    uvicorn.run(app, host="127.0.0.1", port=8000)
