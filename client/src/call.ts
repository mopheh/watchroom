// Webcam chat. Video and audio go straight between browsers (WebRTC); the server only
// relays the setup messages. Everyone connects to everyone else, which suits small calls.
import type { Socket } from 'socket.io-client'
import type {
  CallJoinReply,
  CallSignal,
  ClientToServerEvents, ServerToClientEvents,
  User,
} from './types.ts'

type CallSocket = Socket<ServerToClientEvents, ClientToServerEvents>

// STUN only helps browsers find their public address. Peers behind strict networks
// would also need a TURN relay server, which this doesn't include.
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }]

// A peer is a socket, not a user: the same person in two tabs is two peers
export type CallPeer = { id: string; user: User; stream: MediaStream | null }

export type Call = {
  localStream: MediaStream
  setEnabled: (kind: 'audio' | 'video', enabled: boolean) => void
  stop: () => void
}

type Peer = {
  user: User
  pc: RTCPeerConnection
  stream: MediaStream | null
  // Setup messages must be handled one at a time, in the order they arrived
  queue: Promise<void>
}

// Resolves once we're in the call, or throws with a message fit to show the user
export async function startCall(
  socket: CallSocket,
  onPeers: (peers: CallPeer[]) => void,
): Promise<Call> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access needs https or localhost.')
  }

  let local: MediaStream
  try {
    local = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
  } catch {
    throw new Error('Could not use your camera and microphone. Check the browser permission.')
  }

  const peers = new Map<string, Peer>()
  let stopped = false

  const publish = () =>
    onPeers([...peers].map(([id, p]) => ({ id, user: p.user, stream: p.stream })))

  const signal = (to: string, data: CallSignal) => socket.emit('call:signal', to, data)

  const removePeer = (id: string) => {
    const peer = peers.get(id)
    if (!peer) return
    peer.pc.close()
    peers.delete(id)
    publish()
  }

  const addPeer = (id: string, user: User): Peer => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    const peer: Peer = { user, pc, stream: null, queue: Promise.resolve() }

    for (const track of local.getTracks()) pc.addTrack(track, local)

    // Each ICE candidate is one possible network route to us; send them as they're found
    pc.onicecandidate = (e) => {
      if (e.candidate) signal(id, { candidate: e.candidate.toJSON() })
    }
    // Audio and video arrive as separate tracks of the same stream
    pc.ontrack = (e) => {
      peer.stream = e.streams[0] ?? new MediaStream([e.track])
      publish()
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') removePeer(id)
    }

    peers.set(id, peer)
    publish()
    return peer
  }

  const onSignal = (from: string, user: User, data: CallSignal) => {
    // Someone we haven't met has sent us an offer: they joined after us
    const peer = peers.get(from) ?? addPeer(from, user)

    peer.queue = peer.queue
      .then(async () => {
        const { pc } = peer
        if (data.description) {
          await pc.setRemoteDescription(data.description)
          if (data.description.type === 'offer') {
            await pc.setLocalDescription() // with no argument, this creates the answer
            signal(from, { description: pc.localDescription!.toJSON() })
          }
        } else if (data.candidate) {
          await pc.addIceCandidate(data.candidate)
        }
      })
      .catch((err) => console.error('call signal failed:', err))
  }

  const stop = () => {
    if (stopped) return
    stopped = true
    socket.off('call:signal', onSignal)
    socket.off('call:peer-left', removePeer)
    if (socket.connected) socket.emit('call:leave')
    for (const peer of peers.values()) peer.pc.close()
    peers.clear()
    for (const track of local.getTracks()) track.stop() // turns the camera light off
    onPeers([])
  }

  // Listen before joining, so nothing sent to us in between is missed
  socket.on('call:signal', onSignal)
  socket.on('call:peer-left', removePeer)

  const reply = await new Promise<CallJoinReply>((resolve) => socket.emit('call:join', resolve))
  if (!reply.ok) {
    stop()
    throw new Error(reply.error)
  }

  // We're the newcomer, so we make the offers; the people already here only answer.
  // That way two peers never offer to each other at the same moment.
  for (const { id, user } of reply.peers) {
    const peer = addPeer(id, user)
    peer.queue = peer.queue
      .then(async () => {
        await peer.pc.setLocalDescription() // with no argument, this creates the offer
        signal(id, { description: peer.pc.localDescription!.toJSON() })
      })
      .catch((err) => console.error('call offer failed:', err))
  }

  return {
    localStream: local,
    stop,
    setEnabled: (kind, enabled) => {
      const tracks = kind === 'audio' ? local.getAudioTracks() : local.getVideoTracks()
      for (const track of tracks) track.enabled = enabled
    },
  }
}
