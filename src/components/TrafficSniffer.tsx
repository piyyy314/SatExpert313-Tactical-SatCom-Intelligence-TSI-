import React, { useState, useEffect } from 'react';
import { Binary } from 'lucide-react';

export type PacketProtocol = 'UDP_TELEMETRY' | 'TCP_COMMAND' | 'ICMP_PING';

export interface PacketsUnit {
  id: string;
  protocol: PacketProtocol;
  source: string;
  destination: string;
  payloadHex: string;
  lengthBytes: number;
}

interface SnifferProps {
  isStealthMode: boolean;
}

const UDP_SOURCES = ['192.168.1.100', '10.0.1.12', '172.16.4.20'];
const UDP_DESTINATIONS = ['239.255.42.99', '10.0.1.255', '192.168.1.255'];
const UDP_HEADERS = ['BE 83 00 A4 4E 4F', '1F 90 45 00 02 00', '9A 12 00 40 7B F1', 'C4 08 11 00 8E 22'];
const UDP_LENGTHS = [128, 256, 384, 512, 768, 1024, 1280, 1420];

const TCP_ENDPOINTS = [
  { source: '192.168.1.2', destination: '192.168.1.10' },
  { source: '10.0.1.14', destination: '10.0.1.44' },
  { source: '172.16.4.8', destination: '172.16.4.5' },
  { source: '192.168.1.44', destination: '192.168.1.2' },
];
const TCP_HEADERS = ['45 00 00 40 8F A4', '45 00 02 40 18 50', '45 00 00 B8 7C 18', '45 00 05 64 A1 10'];
const TCP_LENGTHS = [64, 96, 184, 320, 576, 896, 1380];

const ICMP_ENDPOINTS = [
  { source: '192.168.1.2', destination: '192.168.1.1' },
  { source: '10.0.1.44', destination: '10.0.1.1' },
  { source: '172.16.4.12', destination: '172.16.4.1' },
];
const ICMP_HEADERS = ['08 00 F7 FF 00 01', '00 00 FF FF 00 01', '08 00 4D 5A 00 04', '00 00 55 5A 00 04'];
const ICMP_LENGTHS = [60, 64, 84, 96, 112];

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function generateSimulatedPacket(forcedProtocol?: PacketProtocol): PacketsUnit {
  const protocols: PacketProtocol[] = ['UDP_TELEMETRY', 'TCP_COMMAND', 'ICMP_PING'];
  const protocol = forcedProtocol ?? pickRandom(protocols);

  if (protocol === 'UDP_TELEMETRY') {
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      protocol,
      source: pickRandom(UDP_SOURCES),
      destination: pickRandom(UDP_DESTINATIONS),
      payloadHex: pickRandom(UDP_HEADERS),
      lengthBytes: pickRandom(UDP_LENGTHS),
    };
  }

  if (protocol === 'TCP_COMMAND') {
    const pair = pickRandom(TCP_ENDPOINTS);
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      protocol,
      source: pair.source,
      destination: pair.destination,
      payloadHex: pickRandom(TCP_HEADERS),
      lengthBytes: pickRandom(TCP_LENGTHS),
    };
  }

  const icmpPair = pickRandom(ICMP_ENDPOINTS);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    protocol: 'ICMP_PING',
    source: icmpPair.source,
    destination: icmpPair.destination,
    payloadHex: pickRandom(ICMP_HEADERS),
    lengthBytes: pickRandom(ICMP_LENGTHS),
  };
}

export const TrafficSniffer: React.FC<SnifferProps> = ({ isStealthMode }) => {
  const [isRunning, setIsRunning] = useState<boolean>(true);
  const [packets, setPackets] = useState<PacketsUnit[]>([
    { id: '1', protocol: 'UDP_TELEMETRY', source: '192.168.1.100', destination: '239.255.42.99', payloadHex: 'BE 83 00 A4 4E 4F', lengthBytes: 256 },
    { id: '2', protocol: 'TCP_COMMAND', source: '192.168.1.2', destination: '192.168.1.10', payloadHex: '45 00 00 40 8F A4', lengthBytes: 184 },
  ]);

  useEffect(() => {
    if (!isRunning) return;

    const interval = setInterval(() => {
      const newPkt = generateSimulatedPacket();
      setPackets(prev => [newPkt, ...prev].slice(0, 10));
    }, 1000);

    return () => clearInterval(interval);
  }, [isRunning]);

  return (
    <div className="p-6 bg-slate-950 border-2 border-slate-900 rounded-3xl text-slate-100 flex flex-col space-y-6 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900 pb-4">
        <div className="flex items-center space-x-3 min-w-0">
          <Binary className="w-5 h-5 text-cyan-400 animate-pulse shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-black uppercase tracking-wider font-mono">Real-time Satcom Baseband Packet Sniffer</h3>
            <p className="text-[10px] text-slate-500 font-mono">Observe live socket frames, TCP/UDP port streams, and hex payload headers routed over baseband transceiver channels</p>
          </div>
        </div>
        <span className="text-[7.5px] font-mono uppercase bg-slate-900 text-cyan-400 border border-cyan-900/40 px-2 py-0.5 rounded animate-pulse shrink-0">
          SNIFF_CORE
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        
        {/* Left configurations */}
        <div className="md:col-span-4 space-y-4 font-mono min-w-0">
          <div className="bg-slate-950/40 border border-slate-900 p-4 rounded-2xl flex flex-col space-y-4">
            <span className="text-[8px] font-black uppercase text-slate-500 block tracking-widest">Sniffer operations</span>

            <div className="bg-black border border-slate-900 p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 text-[8px]">
              <span className="text-slate-500 uppercase">Capture status</span>
              <button
                onClick={() => setIsRunning(!isRunning)}
                className={`py-1 px-2.5 border rounded-lg font-black uppercase transition shrink-0 ${
                  isRunning ? 'bg-cyan-950 border-cyan-500 text-cyan-400' : 'bg-slate-950 border-slate-900 text-slate-700'
                }`}
              >
                {isRunning ? 'RUNNING' : 'PAUSED'}
              </button>
            </div>

            <div className={`bg-black/60 border border-slate-900 p-3 rounded-2xl text-[8.5px] text-slate-500 leading-relaxed uppercase tracking-wider ${isStealthMode ? 'border-purple-900/40' : ''}`}>
              {isStealthMode ? 'SHANNON_STEALTH_COVERS: Sniffer operates in passive monitor-only posture to hide active telemetry traces.' : 'DEFAULT_MONITORING: Sniffer logs network traffic streams over standard baseband channels.'}
            </div>
          </div>
        </div>

        {/* Right live dump visualization */}
        <div className="md:col-span-8 bg-slate-950/40 border border-slate-900 p-4 rounded-2xl flex flex-col justify-between space-y-4 min-w-0">
          <div className="space-y-2 flex-grow">
            <span className="text-[8px] font-black uppercase text-slate-400 block font-mono">Live Packet Dump Frame Receiver</span>
            
            <div className="bg-black border border-slate-900 p-3.5 h-64 overflow-y-auto scrollbar-thin rounded-xl space-y-2 font-mono text-[7.5px]">
              {packets.map((pkt) => (
                <div key={pkt.id} className="border-b border-slate-900 pb-1.5 flex flex-wrap justify-between items-center gap-2 text-slate-300">
                  <div className="min-w-0">
                    <span className="text-cyan-400 font-bold">[{pkt.protocol}]</span> {pkt.source} ➔ {pkt.destination}
                    <div className="text-slate-500 font-mono text-[6.5px] uppercase">Payload Byte Headers: {pkt.payloadHex}...</div>
                  </div>
                  <span className="text-slate-500 shrink-0 font-bold">LEN: {pkt.lengthBytes}b</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-900 pt-2 flex flex-wrap items-center justify-between gap-2 text-[7px] font-mono text-slate-600 uppercase">
            <span>Interface capturing synchronized with libpcap frameworks</span>
            <span className="text-emerald-400 font-black flex items-center gap-1 shrink-0">
              <Binary className="w-3.5 h-3.5 font-bold" /> REALTIME
            </span>
          </div>
        </div>

      </div>
    </div>
  );
};
