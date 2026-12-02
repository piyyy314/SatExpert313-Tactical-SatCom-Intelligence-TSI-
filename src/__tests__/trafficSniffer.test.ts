import { describe, it, expect } from 'vitest';
import { generateSimulatedPacket } from '../components/TrafficSniffer.tsx';

describe('TrafficSniffer Baseband Packet Frame Generator', () => {
  it('restricts broadcast and multicast destination IPs strictly to UDP_TELEMETRY', () => {
    for (let i = 0; i < 60; i++) {
      const tcpPkt = generateSimulatedPacket('TCP_COMMAND');
      expect(tcpPkt.destination.endsWith('.255')).toBe(false);
      expect(tcpPkt.destination.startsWith('239.')).toBe(false);
      expect(tcpPkt.source).not.toBe(tcpPkt.destination);

      const icmpPkt = generateSimulatedPacket('ICMP_PING');
      expect(icmpPkt.destination.endsWith('.255')).toBe(false);
      expect(icmpPkt.destination.startsWith('239.')).toBe(false);
      expect(icmpPkt.source).not.toBe(icmpPkt.destination);
    }

    const udpDestinations = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const udpPkt = generateSimulatedPacket('UDP_TELEMETRY');
      udpDestinations.add(udpPkt.destination);
    }
    expect(udpDestinations.has('239.255.42.99') || udpDestinations.has('10.0.1.255')).toBe(true);
  });

  it('produces realistic protocol-specific byte lengths (60b-1420b) and distinct hex headers', () => {
    const udpHeaders = new Set<string>();
    const tcpHeaders = new Set<string>();
    const icmpHeaders = new Set<string>();

    for (let i = 0; i < 40; i++) {
      const udp = generateSimulatedPacket('UDP_TELEMETRY');
      const tcp = generateSimulatedPacket('TCP_COMMAND');
      const icmp = generateSimulatedPacket('ICMP_PING');

      expect(udp.lengthBytes).toBeGreaterThanOrEqual(128);
      expect(udp.lengthBytes).toBeLessThanOrEqual(1420);
      expect(tcp.lengthBytes).toBeGreaterThanOrEqual(64);
      expect(tcp.lengthBytes).toBeLessThanOrEqual(1420);
      expect(icmp.lengthBytes).toBeGreaterThanOrEqual(60);
      expect(icmp.lengthBytes).toBeLessThanOrEqual(128);

      udpHeaders.add(udp.payloadHex);
      tcpHeaders.add(tcp.payloadHex);
      icmpHeaders.add(icmp.payloadHex);
    }

    // Distinct protocol header pools
    for (const h of tcpHeaders) {
      expect(udpHeaders.has(h)).toBe(false);
      expect(icmpHeaders.has(h)).toBe(false);
    }
    for (const h of icmpHeaders) {
      expect(udpHeaders.has(h)).toBe(false);
    }
  });
});
