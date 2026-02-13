'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { FiMic, FiMicOff, FiUpload, FiTrash2, FiFile, FiCheck, FiX, FiLoader, FiVolume2, FiChevronDown } from 'react-icons/fi'
import { uploadAndTrainDocument, getDocuments, deleteDocuments } from '@/lib/ragKnowledgeBase'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'

const AGENT_ID = '698f0258e3e5b5e3c4815c5c'
const RAG_ID = '698f02487049059138db002f'

const THEME_VARS = {
  '--background': '160 30% 4%',
  '--foreground': '160 20% 95%',
  '--card': '160 30% 6%',
  '--card-foreground': '160 20% 95%',
  '--popover': '160 30% 9%',
  '--popover-foreground': '160 20% 95%',
  '--primary': '160 20% 95%',
  '--primary-foreground': '160 30% 10%',
  '--secondary': '160 25% 12%',
  '--secondary-foreground': '160 20% 95%',
  '--accent': '160 70% 40%',
  '--accent-foreground': '160 20% 98%',
  '--destructive': '0 63% 31%',
  '--destructive-foreground': '160 20% 98%',
  '--muted': '160 22% 15%',
  '--muted-foreground': '160 15% 60%',
  '--border': '160 22% 15%',
  '--input': '160 22% 20%',
  '--ring': '160 70% 40%',
} as React.CSSProperties

interface TranscriptMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  timestamp: string
  isFinal: boolean
}

interface KBDocument {
  id?: string
  fileName: string
  fileType: 'pdf' | 'docx' | 'txt'
  fileSize?: number
  status?: 'processing' | 'active' | 'failed' | 'deleted'
  uploadedAt?: string
}

type VoiceStatus = 'idle' | 'connecting' | 'ready' | 'listening' | 'processing' | 'speaking' | 'error'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function getTimeString(): string {
  const now = new Date()
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function WaveformCanvas({ status, analyserRef }: { status: VoiceStatus; analyserRef: React.RefObject<AnalyserNode | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const animFrameRef = useRef<number>(0)
  const phaseRef = useRef(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const rect = canvas.getBoundingClientRect()
      canvas.width = rect.width * dpr
      canvas.height = rect.height * dpr
      ctx.scale(dpr, dpr)
      const w = rect.width
      const h = rect.height

      ctx.clearRect(0, 0, w, h)

      const analyser = analyserRef.current
      const isActive = status === 'listening' || status === 'speaking'

      if (analyser && isActive) {
        const bufferLength = analyser.frequencyBinCount
        const dataArray = new Uint8Array(bufferLength)
        analyser.getByteTimeDomainData(dataArray)

        const isListening = status === 'listening'
        const accentColor = isListening ? 'hsl(160, 70%, 40%)' : 'hsl(160, 50%, 60%)'
        const glowColor = isListening ? 'hsla(160, 70%, 40%, 0.12)' : 'hsla(160, 50%, 60%, 0.12)'

        // Draw glow line first
        ctx.lineWidth = 8
        ctx.strokeStyle = glowColor
        ctx.beginPath()
        const sliceWidth = w / bufferLength
        let x = 0
        for (let i = 0; i < bufferLength; i++) {
          const v = dataArray[i] / 128.0
          const y = (v * h) / 2
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
          x += sliceWidth
        }
        ctx.lineTo(w, h / 2)
        ctx.stroke()

        // Main line
        ctx.lineWidth = 2.5
        ctx.strokeStyle = accentColor
        ctx.beginPath()
        x = 0
        for (let i = 0; i < bufferLength; i++) {
          const v = dataArray[i] / 128.0
          const y = (v * h) / 2
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
          x += sliceWidth
        }
        ctx.lineTo(w, h / 2)
        ctx.stroke()
      } else {
        // Idle ambient bars
        phaseRef.current += 0.015
        const phase = phaseRef.current
        const bars = 64
        const barWidth = w / bars
        const isReady = status === 'ready' || status === 'processing'

        for (let i = 0; i < bars; i++) {
          const amplitude = isReady ? 10 : 5
          const barH = Math.abs(Math.sin(phase + i * 0.12)) * amplitude + 1.5
          const x = i * barWidth + barWidth * 0.15
          const bw = barWidth * 0.7

          ctx.fillStyle = isReady ? 'hsla(160, 70%, 40%, 0.25)' : 'hsla(160, 22%, 20%, 0.5)'
          ctx.fillRect(x, h / 2 - barH, bw, barH * 2)
        }
      }

      animFrameRef.current = requestAnimationFrame(draw)
    }

    draw()
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
    }
  }, [status, analyserRef])

  return (
    <div className="w-full h-20 rounded-xl overflow-hidden" style={{ backgroundColor: 'hsl(160 30% 5%)' }}>
      <canvas ref={canvasRef} className="w-full h-full" />
    </div>
  )
}

function TranscriptBubble({ message }: { message: TranscriptMessage }) {
  const isUser = message.role === 'user'
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-3`}>
      <div
        className="max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm"
        style={{
          backgroundColor: isUser ? 'hsl(160 70% 40%)' : 'hsl(160 25% 12%)',
          color: isUser ? 'hsl(160 20% 98%)' : 'hsl(160 20% 95%)',
          borderBottomRightRadius: isUser ? '6px' : '16px',
          borderBottomLeftRadius: isUser ? '16px' : '6px',
          opacity: message.isFinal ? 1 : 0.7,
        }}
      >
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.text}</p>
        <p className="text-[10px] mt-1 opacity-50">{message.timestamp}</p>
      </div>
    </div>
  )
}

function KBFileItem({ doc, onDelete }: { doc: KBDocument; onDelete: (name: string) => void }) {
  return (
    <div
      className="flex items-center gap-3 rounded-lg px-3 py-2.5 group transition-colors hover:bg-secondary/50"
      style={{ backgroundColor: 'hsl(160 25% 12% / 0.4)' }}
    >
      <div className="flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'hsl(160 70% 40% / 0.1)' }}>
        <FiFile className="w-4 h-4" style={{ color: 'hsl(160 70% 40%)' }} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{doc.fileName}</p>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="text-[10px] text-muted-foreground uppercase font-medium">{doc.fileType}</span>
          {doc.fileSize != null && (
            <span className="text-[10px] text-muted-foreground">{formatFileSize(doc.fileSize)}</span>
          )}
          <Badge
            className="text-[9px] px-1.5 py-0 h-4 leading-none border-0"
            style={{
              backgroundColor: doc.status === 'active' ? 'hsl(160 70% 40% / 0.12)' : doc.status === 'failed' ? 'hsl(0 63% 31% / 0.15)' : 'hsl(45 80% 50% / 0.12)',
              color: doc.status === 'active' ? 'hsl(160 70% 50%)' : doc.status === 'failed' ? 'hsl(0 70% 60%)' : 'hsl(45 80% 55%)',
            }}
          >
            {doc.status === 'active' ? 'Ready' : doc.status === 'failed' ? 'Failed' : 'Processing'}
          </Badge>
        </div>
      </div>
      <button
        onClick={(e) => {
          e.stopPropagation()
          onDelete(doc.fileName)
        }}
        className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded-md"
        style={{ color: 'hsl(0 70% 60%)' }}
        title="Remove document"
      >
        <FiTrash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

// Sample data
const SAMPLE_DOCUMENTS: KBDocument[] = [
  { id: 's1', fileName: 'product-manual-v3.pdf', fileType: 'pdf', fileSize: 2456000, status: 'active' },
  { id: 's2', fileName: 'faq-database.docx', fileType: 'docx', fileSize: 890000, status: 'active' },
  { id: 's3', fileName: 'troubleshooting-guide.txt', fileType: 'txt', fileSize: 340000, status: 'active' },
  { id: 's4', fileName: 'api-specs-2024.pdf', fileType: 'pdf', fileSize: 5120000, status: 'processing' },
]

const SAMPLE_TRANSCRIPT: TranscriptMessage[] = [
  { id: 's1', role: 'user', text: 'What are the main features of the Pro Plan?', timestamp: '10:32 AM', isFinal: true },
  { id: 's2', role: 'assistant', text: 'The Pro Plan includes unlimited API calls, priority support, custom integrations, and advanced analytics. It also comes with a dedicated account manager and 99.9% uptime SLA.', timestamp: '10:32 AM', isFinal: true },
  { id: 's3', role: 'user', text: 'How do I set up the webhook integration?', timestamp: '10:33 AM', isFinal: true },
  { id: 's4', role: 'assistant', text: 'To set up webhook integration, navigate to Settings, then Integrations, and click Add Webhook. Enter your endpoint URL and select the events you want to subscribe to. You can test the connection before saving.', timestamp: '10:33 AM', isFinal: true },
  { id: 's5', role: 'user', text: 'What happens if a webhook delivery fails?', timestamp: '10:34 AM', isFinal: true },
  { id: 's6', role: 'assistant', text: 'Failed webhook deliveries are automatically retried up to 5 times with exponential backoff. You can view delivery logs in the Webhooks section. If all retries fail, you will receive an email notification.', timestamp: '10:34 AM', isFinal: true },
]

function AgentInfoCard() {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="rounded-xl border shadow-lg overflow-hidden transition-all duration-200" style={{ backgroundColor: 'hsl(160 30% 6%)', borderColor: 'hsl(160 22% 15%)', maxWidth: '280px' }}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: 'hsl(160 70% 40%)' }} />
        <span className="font-medium">Powered by Lyzr Agents</span>
        <FiChevronDown className={`w-3 h-3 ml-auto transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && (
        <div className="px-3 pb-3 space-y-2.5 border-t" style={{ borderColor: 'hsl(160 22% 15%)' }}>
          <div className="flex items-start gap-2 pt-2.5">
            <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: 'hsl(160 70% 40%)' }} />
            <div>
              <p className="text-xs font-medium text-foreground">Product Voice Assistant</p>
              <p className="text-[10px] text-muted-foreground leading-relaxed">Voice agent for product knowledge queries</p>
              <p className="text-[10px] text-muted-foreground font-mono mt-0.5 opacity-70">{AGENT_ID}</p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: 'hsl(160 50% 60%)' }} />
            <div>
              <p className="text-xs font-medium text-foreground">Knowledge Base (RAG)</p>
              <p className="text-[10px] text-muted-foreground leading-relaxed">Document storage and retrieval</p>
              <p className="text-[10px] text-muted-foreground font-mono mt-0.5 opacity-70">{RAG_ID}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function Page() {
  // Voice state
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle')
  const [transcript, setTranscript] = useState<TranscriptMessage[]>([])
  const [isMuted, setIsMuted] = useState(false)
  const isMutedRef = useRef(false)
  const [connectionError, setConnectionError] = useState<string | null>(null)

  // KB state
  const [documents, setDocuments] = useState<KBDocument[]>([])
  const [kbLoading, setKbLoading] = useState(false)
  const [kbUploading, setKbUploading] = useState(false)
  const [kbError, setKbError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

  // Sample data toggle
  const [showSample, setShowSample] = useState(false)

  // Refs for WebSocket / audio
  const wsRef = useRef<WebSocket | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  const micContextRef = useRef<AudioContext | null>(null)
  const playbackContextRef = useRef<AudioContext | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const nextPlayTimeRef = useRef(0)
  const transcriptEndRef = useRef<HTMLDivElement>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const sampleRateRef = useRef(24000)
  const idCounterRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const voiceStatusRef = useRef<VoiceStatus>('idle')

  // Keep voiceStatus in sync with ref for closures
  useEffect(() => {
    voiceStatusRef.current = voiceStatus
  }, [voiceStatus])

  // Sync mute ref
  useEffect(() => {
    isMutedRef.current = isMuted
  }, [isMuted])

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [transcript])

  // Load documents on mount
  useEffect(() => {
    fetchDocuments()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Fetch KB documents
  const fetchDocuments = useCallback(async () => {
    setKbLoading(true)
    setKbError(null)
    try {
      const result = await getDocuments(RAG_ID)
      if (result.success && Array.isArray(result.documents)) {
        setDocuments(result.documents as KBDocument[])
      } else {
        setDocuments([])
      }
    } catch {
      setKbError('Failed to load documents')
    } finally {
      setKbLoading(false)
    }
  }, [])

  // Upload document
  const handleUpload = useCallback(async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      setKbError('File size exceeds 10MB limit')
      return
    }
    const ext = file.name.split('.').pop()?.toLowerCase()
    if (!ext || !['pdf', 'docx', 'txt'].includes(ext)) {
      setKbError('Unsupported file type. Use PDF, DOCX, or TXT.')
      return
    }
    setKbUploading(true)
    setKbError(null)
    try {
      const result = await uploadAndTrainDocument(RAG_ID, file)
      if (result.success) {
        await fetchDocuments()
      } else {
        setKbError(result.error ?? 'Upload failed')
      }
    } catch {
      setKbError('Upload failed')
    } finally {
      setKbUploading(false)
    }
  }, [fetchDocuments])

  // Delete document
  const handleDelete = useCallback(async (fileName: string) => {
    setKbError(null)
    try {
      const result = await deleteDocuments(RAG_ID, [fileName])
      if (result.success) {
        setDocuments(prev => prev.filter(d => d.fileName !== fileName))
      } else {
        setKbError(result.error ?? 'Delete failed')
      }
    } catch {
      setKbError('Delete failed')
    }
  }, [])

  // Drag handlers
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleUpload(file)
  }, [handleUpload])

  // Play audio chunk sequentially
  const playAudioChunk = useCallback((base64Audio: string, sampleRate: number) => {
    const playbackCtx = playbackContextRef.current
    if (!playbackCtx) return

    try {
      const binaryString = atob(base64Audio)
      const bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }

      const pcm16 = new Int16Array(bytes.buffer)
      const float32 = new Float32Array(pcm16.length)
      for (let i = 0; i < pcm16.length; i++) {
        float32[i] = pcm16[i] / 32768
      }

      const audioBuffer = playbackCtx.createBuffer(1, float32.length, sampleRate)
      audioBuffer.getChannelData(0).set(float32)

      const sourceNode = playbackCtx.createBufferSource()
      sourceNode.buffer = audioBuffer
      sourceNode.connect(playbackCtx.destination)

      const currentTime = playbackCtx.currentTime
      const startTime = Math.max(currentTime, nextPlayTimeRef.current)
      sourceNode.start(startTime)
      nextPlayTimeRef.current = startTime + audioBuffer.duration
    } catch (err) {
      console.error('Audio playback error:', err)
    }
  }, [])

  // Cleanup resources
  const cleanup = useCallback((closeWs: boolean = true) => {
    if (processorRef.current) {
      try { processorRef.current.disconnect() } catch { /* ignore */ }
      processorRef.current = null
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop())
      micStreamRef.current = null
    }
    if (micContextRef.current) {
      micContextRef.current.close().catch(() => {})
      micContextRef.current = null
    }
    if (playbackContextRef.current) {
      playbackContextRef.current.close().catch(() => {})
      playbackContextRef.current = null
    }
    if (closeWs && wsRef.current) {
      try { wsRef.current.close() } catch { /* ignore */ }
      wsRef.current = null
    }
    analyserRef.current = null
    nextPlayTimeRef.current = 0
  }, [])

  // Start microphone capture
  const startMicrophone = useCallback(async (ws: WebSocket, sampleRate: number) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      micStreamRef.current = stream

      const audioCtx = new AudioContext({ sampleRate })
      micContextRef.current = audioCtx

      const source = audioCtx.createMediaStreamSource(stream)

      // Analyser for waveform
      const analyser = audioCtx.createAnalyser()
      analyser.fftSize = 2048
      source.connect(analyser)
      analyserRef.current = analyser

      // IMPORTANT: Silent gain node to prevent echo
      const silentGain = audioCtx.createGain()
      silentGain.gain.value = 0
      silentGain.connect(audioCtx.destination)

      const processor = audioCtx.createScriptProcessor(4096, 1, 1)
      source.connect(processor)
      processor.connect(silentGain)
      processorRef.current = processor

      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return
        if (isMutedRef.current) return

        const inputData = e.inputBuffer.getChannelData(0)
        const pcm16 = new Int16Array(inputData.length)
        for (let i = 0; i < inputData.length; i++) {
          pcm16[i] = Math.max(-32768, Math.min(32767, Math.floor(inputData[i] * 32768)))
        }
        const uint8 = new Uint8Array(pcm16.buffer)
        let binary = ''
        const chunkSize = 8192
        for (let offset = 0; offset < uint8.length; offset += chunkSize) {
          const slice = uint8.subarray(offset, Math.min(offset + chunkSize, uint8.length))
          binary += String.fromCharCode.apply(null, Array.from(slice))
        }
        const base64 = btoa(binary)

        try {
          ws.send(JSON.stringify({ type: 'audio', audio: base64, sampleRate }))
        } catch {
          // send failed
        }
      }

      setVoiceStatus('listening')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone access denied'
      if (msg.includes('NotAllowed') || msg.includes('Permission') || msg.includes('denied')) {
        setConnectionError('Microphone permission denied. Please allow microphone access in your browser and try again.')
      } else {
        setConnectionError(msg)
      }
      setVoiceStatus('error')
    }
  }, [])

  // Start voice session
  const startVoiceSession = useCallback(async () => {
    setVoiceStatus('connecting')
    setConnectionError(null)
    setTranscript([])
    nextPlayTimeRef.current = 0
    idCounterRef.current = 0

    try {
      const res = await fetch('https://voice-sip.studio.lyzr.ai/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: AGENT_ID }),
      })

      if (!res.ok) {
        throw new Error('Failed to start voice session (status ' + res.status + ')')
      }

      const data = await res.json()
      const wsUrl = data?.wsUrl
      const sampleRate = data?.audioConfig?.sampleRate ?? 24000
      sampleRateRef.current = sampleRate

      if (!wsUrl) {
        throw new Error('No WebSocket URL received from server')
      }

      // Create separate playback context
      const playbackCtx = new AudioContext({ sampleRate })
      playbackContextRef.current = playbackCtx

      // Connect WebSocket
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        setVoiceStatus('ready')
        startMicrophone(ws, sampleRate)
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)

          if (msg.type === 'audio') {
            setVoiceStatus('speaking')
            playAudioChunk(msg.audio, sampleRate)
          } else if (msg.type === 'transcript') {
            const role: 'user' | 'assistant' = msg.role === 'user' ? 'user' : 'assistant'
            const text = msg.text ?? msg.content ?? msg.transcript ?? ''
            if (text.trim()) {
              const now = getTimeString()
              const isFinal = msg.final !== false

              setTranscript(prev => {
                // For interim (non-final), update the last message of same role if it exists and is also interim
                if (!isFinal) {
                  const lastIdx = prev.length - 1
                  if (lastIdx >= 0 && prev[lastIdx].role === role && !prev[lastIdx].isFinal) {
                    const updated = [...prev]
                    updated[lastIdx] = { ...updated[lastIdx], text: text.trim(), timestamp: now }
                    return updated
                  }
                  idCounterRef.current += 1
                  return [...prev, { id: 'i_' + idCounterRef.current, role, text: text.trim(), timestamp: now, isFinal: false }]
                }

                // Final - replace the last interim of same role, or add new
                const lastIdx = prev.length - 1
                if (lastIdx >= 0 && prev[lastIdx].role === role && !prev[lastIdx].isFinal) {
                  const updated = [...prev]
                  idCounterRef.current += 1
                  updated[lastIdx] = { id: 'f_' + idCounterRef.current, role, text: text.trim(), timestamp: now, isFinal: true }
                  return updated
                }
                idCounterRef.current += 1
                return [...prev, { id: 'f_' + idCounterRef.current, role, text: text.trim(), timestamp: now, isFinal: true }]
              })

              if (isFinal && role === 'user') {
                setVoiceStatus('processing')
              }
              if (isFinal && role === 'assistant') {
                // After assistant finishes, go back to listening
                setTimeout(() => {
                  setVoiceStatus(prev => {
                    if (prev === 'speaking' || prev === 'processing') return 'listening'
                    return prev
                  })
                }, 500)
              }
            }
          } else if (msg.type === 'thinking') {
            setVoiceStatus('processing')
          } else if (msg.type === 'clear') {
            nextPlayTimeRef.current = 0
          } else if (msg.type === 'error') {
            setConnectionError(msg.message ?? msg.error ?? 'Voice error occurred')
            setVoiceStatus('error')
          }
        } catch {
          // Non-JSON message, skip
        }
      }

      ws.onerror = () => {
        setConnectionError('WebSocket connection error')
        setVoiceStatus('error')
      }

      ws.onclose = () => {
        if (voiceStatusRef.current !== 'idle' && voiceStatusRef.current !== 'error') {
          setVoiceStatus('idle')
        }
        cleanup(false)
      }
    } catch (err) {
      setConnectionError(err instanceof Error ? err.message : 'Failed to start voice session')
      setVoiceStatus('error')
    }
  }, [playAudioChunk, startMicrophone, cleanup])

  // End conversation
  const endConversation = useCallback(() => {
    cleanup(true)
    setVoiceStatus('idle')
  }, [cleanup])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const statusLabel = (s: VoiceStatus) => {
    switch (s) {
      case 'idle': return 'Ready to connect'
      case 'connecting': return 'Connecting...'
      case 'ready': return 'Connected'
      case 'listening': return 'Listening...'
      case 'processing': return 'Processing...'
      case 'speaking': return 'Speaking...'
      case 'error': return 'Error'
      default: return 'Ready'
    }
  }

  const isConnected = voiceStatus !== 'idle' && voiceStatus !== 'error' && voiceStatus !== 'connecting'
  const displayDocs = showSample ? SAMPLE_DOCUMENTS : documents
  const displayTranscript = showSample ? SAMPLE_TRANSCRIPT : transcript
  const activeDocCount = displayDocs.filter(d => d.status === 'active').length

  return (
    <div style={THEME_VARS} className="min-h-screen bg-background text-foreground font-sans">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b" style={{ borderColor: 'hsl(160 22% 15%)', backgroundColor: 'hsl(160 30% 4% / 0.92)', backdropFilter: 'blur(16px)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shadow-lg" style={{ background: 'linear-gradient(135deg, hsl(160 70% 40%), hsl(160 60% 28%))' }}>
              <FiVolume2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-foreground" style={{ letterSpacing: '-0.01em' }}>VoiceKB</h1>
              <p className="text-[11px] text-muted-foreground leading-none mt-0.5">Voice-Enabled Product Knowledge Assistant</p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            {/* Sample toggle */}
            <div className="hidden sm:flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Sample Data</span>
              <Switch checked={showSample} onCheckedChange={setShowSample} />
            </div>

            {/* Connection status */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full" style={{ backgroundColor: 'hsl(160 25% 12% / 0.6)' }}>
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isConnected ? 'animate-pulse' : ''}`} style={{ backgroundColor: isConnected ? 'hsl(160 70% 40%)' : voiceStatus === 'error' ? 'hsl(0 63% 50%)' : 'hsl(160 22% 30%)' }} />
              <span className="text-[11px] font-medium text-muted-foreground">{statusLabel(voiceStatus)}</span>
            </div>

            {/* End button */}
            {isConnected && (
              <Button
                size="sm"
                variant="outline"
                onClick={endConversation}
                className="text-xs h-8 border-destructive/30 hover:bg-destructive/10"
                style={{ color: 'hsl(0 70% 60%)', borderColor: 'hsl(0 63% 31% / 0.3)' }}
              >
                <FiX className="w-3.5 h-3.5 mr-1" />
                End
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile sample toggle */}
      <div className="sm:hidden px-4 pt-3 flex items-center justify-end gap-2">
        <span className="text-xs text-muted-foreground">Sample Data</span>
        <Switch checked={showSample} onCheckedChange={setShowSample} />
      </div>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6">
        <div className="flex flex-col lg:flex-row gap-4 sm:gap-6" style={{ height: 'calc(100vh - 110px)' }}>

          {/* Left Panel - Knowledge Base (30%) */}
          <div className="w-full lg:w-[30%] flex-shrink-0 lg:h-full">
            <Card className="h-full border" style={{ backgroundColor: 'hsl(160 30% 6%)', borderColor: 'hsl(160 22% 15%)' }}>
              <CardContent className="p-4 h-full flex flex-col">
                {/* KB Header */}
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Knowledge Base</h2>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Upload documents for voice queries</p>
                  </div>
                  {activeDocCount > 0 && (
                    <Badge className="text-[10px] px-2 py-0.5 border-0" style={{ backgroundColor: 'hsl(160 70% 40% / 0.15)', color: 'hsl(160 70% 50%)' }}>
                      <FiCheck className="mr-1 w-3 h-3" />
                      Ready
                    </Badge>
                  )}
                </div>

                {/* Drop Zone */}
                <div
                  className={`relative border-2 border-dashed rounded-xl p-5 text-center transition-all duration-200 cursor-pointer flex-shrink-0 ${dragOver ? 'scale-[1.01]' : ''}`}
                  style={{
                    borderColor: dragOver ? 'hsl(160 70% 40%)' : 'hsl(160 22% 18%)',
                    backgroundColor: dragOver ? 'hsl(160 70% 40% / 0.06)' : 'transparent',
                  }}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) handleUpload(file)
                      if (e.target) e.target.value = ''
                    }}
                  />
                  <div className="flex flex-col items-center gap-2">
                    {kbUploading ? (
                      <FiLoader className="w-7 h-7 animate-spin" style={{ color: 'hsl(160 70% 40%)' }} />
                    ) : (
                      <FiUpload className="w-7 h-7" style={{ color: 'hsl(160 15% 55%)' }} />
                    )}
                    <p className="text-xs font-medium text-foreground">
                      {kbUploading ? 'Uploading...' : 'Drop files or click to browse'}
                    </p>
                    <p className="text-[10px] text-muted-foreground">PDF, DOCX, TXT up to 10MB</p>
                  </div>
                </div>

                {/* KB Error */}
                {kbError && (
                  <div className="mt-3 flex items-start gap-2 text-xs rounded-lg px-3 py-2" style={{ backgroundColor: 'hsl(0 63% 31% / 0.12)', color: 'hsl(0 70% 60%)' }}>
                    <FiX className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    <span>{kbError}</span>
                  </div>
                )}

                <Separator className="my-3" style={{ backgroundColor: 'hsl(160 22% 15%)' }} />

                {/* Documents Header */}
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Documents ({displayDocs.length})</span>
                  <button onClick={fetchDocuments} className="text-[10px] font-medium px-2 py-1 rounded-md transition-colors text-muted-foreground hover:text-foreground hover:bg-secondary/50">
                    Refresh
                  </button>
                </div>

                {/* Document List */}
                <ScrollArea className="flex-1 -mx-1 px-1">
                  {kbLoading && displayDocs.length === 0 ? (
                    <div className="flex items-center justify-center py-8">
                      <FiLoader className="w-5 h-5 animate-spin text-muted-foreground" />
                    </div>
                  ) : displayDocs.length === 0 ? (
                    <div className="text-center py-8">
                      <FiFile className="w-7 h-7 mx-auto mb-2 opacity-30" style={{ color: 'hsl(160 15% 60%)' }} />
                      <p className="text-xs text-muted-foreground">No documents uploaded yet</p>
                      <p className="text-[10px] text-muted-foreground mt-1 opacity-70">Upload files to enable knowledge queries</p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {displayDocs.map((doc, i) => (
                        <KBFileItem key={doc.id ?? doc.fileName + i} doc={doc} onDelete={handleDelete} />
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </div>

          {/* Right Panel - Voice Conversation (70%) */}
          <div className="w-full lg:w-[70%] flex flex-col gap-4 lg:h-full min-h-0">
            {/* Waveform Visualizer */}
            <Card className="border flex-shrink-0" style={{ backgroundColor: 'hsl(160 30% 6%)', borderColor: 'hsl(160 22% 15%)' }}>
              <CardContent className="p-4">
                <WaveformCanvas status={voiceStatus} analyserRef={analyserRef} />
              </CardContent>
            </Card>

            {/* Microphone Controls */}
            <Card className="border flex-shrink-0" style={{ backgroundColor: 'hsl(160 30% 6%)', borderColor: 'hsl(160 22% 15%)' }}>
              <CardContent className="py-6 px-4">
                <div className="flex flex-col items-center gap-3">
                  {/* Mic Button */}
                  <div className="relative">
                    <button
                      onClick={() => {
                        if (voiceStatus === 'idle' || voiceStatus === 'error') {
                          startVoiceSession()
                        } else if (isConnected) {
                          endConversation()
                        }
                      }}
                      disabled={voiceStatus === 'connecting'}
                      className="relative w-20 h-20 rounded-full flex items-center justify-center transition-all duration-300 hover:scale-105 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-70"
                      style={{
                        backgroundColor: isConnected ? 'hsl(160 70% 40%)' : voiceStatus === 'connecting' ? 'hsl(160 40% 25%)' : 'hsl(160 25% 12%)',
                        boxShadow: isConnected ? '0 0 30px hsl(160 70% 40% / 0.25), 0 0 60px hsl(160 70% 40% / 0.08)' : '0 4px 12px hsl(160 30% 4% / 0.4)',
                      }}
                    >
                      {voiceStatus === 'connecting' ? (
                        <FiLoader className="w-8 h-8 animate-spin" style={{ color: 'hsl(160 70% 40%)' }} />
                      ) : isConnected ? (
                        <FiMic className="w-8 h-8 text-white" />
                      ) : (
                        <FiMic className="w-8 h-8" style={{ color: 'hsl(160 15% 55%)' }} />
                      )}
                    </button>
                    {/* Pulse ring when listening */}
                    {voiceStatus === 'listening' && (
                      <span className="absolute inset-0 rounded-full animate-ping opacity-15" style={{ backgroundColor: 'hsl(160 70% 40%)' }} />
                    )}
                  </div>

                  {/* Status */}
                  <p className="text-sm font-medium" style={{ color: isConnected ? 'hsl(160 70% 50%)' : 'hsl(160 15% 55%)' }}>
                    {voiceStatus === 'idle' ? 'Tap to start conversation' : voiceStatus === 'error' ? 'Tap to retry' : statusLabel(voiceStatus)}
                  </p>

                  {/* Mute when connected */}
                  {isConnected && (
                    <button
                      onClick={() => setIsMuted(prev => !prev)}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all duration-200"
                      style={{
                        backgroundColor: isMuted ? 'hsl(0 63% 31% / 0.15)' : 'hsl(160 25% 12%)',
                        color: isMuted ? 'hsl(0 70% 60%)' : 'hsl(160 15% 60%)',
                      }}
                    >
                      {isMuted ? <FiMicOff className="w-4 h-4" /> : <FiMic className="w-4 h-4" />}
                      {isMuted ? 'Unmute' : 'Mute'}
                    </button>
                  )}

                  {/* Error message */}
                  {connectionError && (
                    <div className="flex items-start gap-2 text-xs rounded-lg px-3 py-2.5 max-w-sm" style={{ backgroundColor: 'hsl(0 63% 31% / 0.12)', color: 'hsl(0 70% 60%)' }}>
                      <FiX className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{connectionError}</span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Transcript */}
            <Card className="border flex-1 min-h-0 flex flex-col" style={{ backgroundColor: 'hsl(160 30% 6%)', borderColor: 'hsl(160 22% 15%)' }}>
              <CardHeader className="pb-2 pt-3 px-4 flex-shrink-0">
                <CardTitle className="text-xs font-semibold text-foreground flex items-center gap-2">
                  Conversation Transcript
                  {displayTranscript.length > 0 && (
                    <Badge className="text-[9px] px-1.5 h-4 border-0" style={{ backgroundColor: 'hsl(160 25% 12%)', color: 'hsl(160 15% 60%)' }}>
                      {displayTranscript.length}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 pt-1 flex-1 min-h-0">
                <ScrollArea className="h-full">
                  {displayTranscript.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <div className="w-14 h-14 rounded-full flex items-center justify-center mb-3" style={{ backgroundColor: 'hsl(160 25% 12%)' }}>
                        <FiVolume2 className="w-6 h-6 text-muted-foreground opacity-50" />
                      </div>
                      <p className="text-sm font-medium text-foreground mb-1">No conversation yet</p>
                      <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                        Upload product documents to the knowledge base, then tap the microphone to start asking questions with your voice.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-0.5 pr-2">
                      {displayTranscript.map((msg) => (
                        <TranscriptBubble key={msg.id} message={msg} />
                      ))}
                      <div ref={transcriptEndRef} />
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      {/* Agent Info Footer */}
      <div className="fixed bottom-20 right-4 z-40">
        <AgentInfoCard />
      </div>
    </div>
  )
}
