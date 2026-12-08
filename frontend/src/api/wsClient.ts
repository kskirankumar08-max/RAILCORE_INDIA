export type WsConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface SimulationWsMessage {
  type: string
  status?: string
  phase?: number
  received?: string
  [key: string]: unknown
}

export class SimulationWebSocketClient {
  private socket: WebSocket | null = null
  private url: string

  constructor(path = '/ws/simulation') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    this.url = `${protocol}//${window.location.host}${path}`
  }

  connect(handlers: {
    onStateChange?: (state: WsConnectionState) => void
    onMessage?: (message: SimulationWsMessage) => void
  }): void {
    this.disconnect()
    handlers.onStateChange?.('connecting')

    const ws = new WebSocket(this.url)
    this.socket = ws

    ws.onopen = () => {
      handlers.onStateChange?.('connected')
    }

    ws.onmessage = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as SimulationWsMessage
        handlers.onMessage?.(parsed)
      } catch {
        // Ignore malformed non-JSON messages
      }
    }

    ws.onerror = () => {
      handlers.onStateChange?.('error')
    }

    ws.onclose = () => {
      handlers.onStateChange?.('disconnected')
      if (this.socket === ws) {
        this.socket = null
      }
    }
  }

  send(payload: Record<string, unknown>): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false
    }
    this.socket.send(JSON.stringify(payload))
    return true
  }

  ping(): boolean {
    return this.send({ type: 'ping' })
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.close()
      this.socket = null
    }
  }
}
