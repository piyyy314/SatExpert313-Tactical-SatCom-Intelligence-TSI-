import { describe, it, expect } from 'vitest';
import {
  DETECTED_FIRES,
  HORMUZ_BURNING_VESSELS,
  HORMUZ_MARITIME_FIRES,
  MIDDLE_EAST_LAND_FIRES,
  ALL_MIDDLE_EAST_AND_HORMUZ_FIRES,
  DETECTED_MALWARE_C2,
  LIVE_AIS_FLEET,
  getTelstar11NTransportParams
} from '../utils/heatmapData.ts';
import {
  HORMUZ_AIS_VESSELS,
  HORMUZ_SHIPPING_LANES,
  computeVesselFireProximity,
  calculateDistanceNm
} from '../utils/maritimeAisData.ts';
import { nasaFirmsService } from '../services/nasaFirmsService.ts';

describe('Heatmap & NASA FIRMS Live Fire Intelligence Suite', () => {
  it('contains verified thermal fire detections with realistic radiative power and temperatures', () => {
    expect(DETECTED_FIRES.length).toBeGreaterThanOrEqual(20);
    for (const fire of DETECTED_FIRES) {
      expect(fire.lat).toBeGreaterThanOrEqual(-90);
      expect(fire.lat).toBeLessThanOrEqual(90);
      expect(fire.lng).toBeGreaterThanOrEqual(-180);
      expect(fire.lng).toBeLessThanOrEqual(180);
      expect(fire.frp).toBeGreaterThan(0); // Megawatts
      expect(fire.brightnessTempK).toBeGreaterThan(300); // Kelvin
      expect(fire.confidence).toBeGreaterThanOrEqual(80);
      expect(['EXTREME', 'HIGH', 'MODERATE']).toContain(fire.severity);
      expect(['MARITIME_SHIP', 'LAND_FIRE']).toContain(fire.category);
    }
  });

  it('tracks all maritime ship fires in the Strait of Hormuz with vessel details and MMSI/incident types', () => {
    expect(HORMUZ_MARITIME_FIRES.length).toBe(8);
    for (const vesselFire of HORMUZ_MARITIME_FIRES) {
      expect(vesselFire.category).toBe('MARITIME_SHIP');
      expect(vesselFire.clusterRegion).toContain('Strait of Hormuz');
      // Lat / Lng bounded by Strait of Hormuz & Gulf of Oman corridor (lat 24.5 to 27.5 N, lng 54.5 to 57.5 E)
      expect(vesselFire.lat).toBeGreaterThanOrEqual(24.5);
      expect(vesselFire.lat).toBeLessThanOrEqual(27.5);
      expect(vesselFire.lng).toBeGreaterThanOrEqual(54.5);
      expect(vesselFire.lng).toBeLessThanOrEqual(57.5);
      // Must have vessel specifics
      expect(vesselFire.vesselDetails).toBeDefined();
      expect(vesselFire.vesselDetails?.vesselName.length).toBeGreaterThan(0);
      expect(vesselFire.vesselDetails?.mmsi).toMatch(/^\d{9}$/);
      expect(vesselFire.vesselDetails?.imo?.length).toBeGreaterThan(0);
      expect(vesselFire.vesselDetails?.incidentType.length).toBeGreaterThan(0);
    }
  });

  it('unifies all 8 burning Hormuz vessels identically across HORMUZ_MARITIME_FIRES, HORMUZ_AIS_VESSELS, and LIVE_AIS_FLEET', () => {
    expect(HORMUZ_BURNING_VESSELS.length).toBe(8);
    const burningAis = computeVesselFireProximity(HORMUZ_AIS_VESSELS, ALL_MIDDLE_EAST_AND_HORMUZ_FIRES)
      .filter(v => v.fireHazardStatus === 'ON_FIRE');
    expect(burningAis.length).toBe(8);

    const burningMmsis = new Set<string>();
    for (const canonical of HORMUZ_BURNING_VESSELS) {
      expect(canonical.mmsi).toMatch(/^\d{9}$/);
      expect(burningMmsis.has(canonical.mmsi)).toBe(false);
      burningMmsis.add(canonical.mmsi);

      const fireEntry = HORMUZ_MARITIME_FIRES.find(f => f.id === canonical.fireId);
      const aisEntry = burningAis.find(v => v.associatedFireId === canonical.fireId);
      const fleetEntry = LIVE_AIS_FLEET.find(v => v.activeFireIncidentId === canonical.fireId);

      expect(fireEntry).toBeDefined();
      expect(aisEntry).toBeDefined();
      expect(fleetEntry).toBeDefined();

      expect(fireEntry?.vesselDetails?.vesselName).toBe(canonical.vesselName);
      expect(aisEntry?.name).toBe(canonical.vesselName);
      expect(fleetEntry?.vesselName).toBe(canonical.vesselName);

      expect(fireEntry?.vesselDetails?.flag).toBe(canonical.flag);
      expect(aisEntry?.flag).toBe(canonical.flag);
      expect(fleetEntry?.flag).toBe(canonical.flag);

      expect(fireEntry?.vesselDetails?.mmsi).toBe(canonical.mmsi);
      expect(aisEntry?.mmsi).toBe(canonical.mmsi);
      expect(fleetEntry?.mmsi).toBe(canonical.mmsi);

      expect(fireEntry?.vesselDetails?.imo).toBe(canonical.imo);
      expect(aisEntry?.imo).toBe(canonical.imo);
      expect(fleetEntry?.imo).toBe(canonical.imo);

      expect(fireEntry?.frp).toBe(canonical.frp);
      expect(aisEntry?.nearestFireFrp).toBe(canonical.frp);

      expect(fireEntry?.lat).toBe(canonical.lat);
      expect(aisEntry?.lat).toBe(canonical.lat);
      expect(fleetEntry?.lat).toBe(canonical.lat);

      expect(fireEntry?.lng).toBe(canonical.lng);
      expect(aisEntry?.lng).toBe(canonical.lng);
      expect(fleetEntry?.lng).toBe(canonical.lng);
    }

    // Specific regression checks: MT Front Altair and Front Empress
    const frontAltair = aisEntryByName(burningAis, 'MT Front Altair');
    expect(frontAltair.mmsi).toBe('538008123');
    expect(frontAltair.flag).toBe('Marshall Islands');
    expect(frontAltair.nearestFireFrp).toBe(640);

    const frontEmpress = aisEntryByName(burningAis, 'Front Empress');
    expect(frontEmpress.mmsi).toBe('636019482');
    expect(frontEmpress.flag).toBe('Liberia');
    expect(frontEmpress.nearestFireFrp).toBe(460);

    const advantageSweet = aisEntryByName(burningAis, 'Advantage Sweet');
    expect(advantageSweet.mmsi).toBe('538019842');
    expect(advantageSweet.mmsi).not.toBe(frontEmpress.mmsi);
  });

  it('tracks land fires across all Middle East regions with facility types and fuel sources', () => {
    expect(MIDDLE_EAST_LAND_FIRES.length).toBeGreaterThanOrEqual(24);
    const countries = MIDDLE_EAST_LAND_FIRES.map(f => f.countryOrWaterBody);
    
    // Verifies coverage across Middle Eastern states
    expect(countries.some(c => c.includes('Iran'))).toBe(true);
    expect(countries.some(c => c.includes('Iraq'))).toBe(true);
    expect(countries.some(c => c.includes('Syria'))).toBe(true);
    expect(countries.some(c => c.includes('Lebanon'))).toBe(true);
    expect(countries.some(c => c.includes('Kuwait'))).toBe(true);
    expect(countries.some(c => c.includes('Saudi Arabia'))).toBe(true);
    expect(countries.some(c => c.includes('Yemen'))).toBe(true);
    expect(countries.some(c => c.includes('United Arab Emirates'))).toBe(true);
    expect(countries.some(c => c.includes('Oman'))).toBe(true);
    expect(countries.some(c => c.includes('Qatar'))).toBe(true);
    expect(countries.some(c => c.includes('Bahrain'))).toBe(true);
    expect(countries.some(c => c.includes('Egypt'))).toBe(true);
    expect(countries.some(c => c.includes('Jordan'))).toBe(true);

    for (const landFire of MIDDLE_EAST_LAND_FIRES) {
      expect(landFire.category).toBe('LAND_FIRE');
      expect(landFire.landFacilityDetails).toBeDefined();
      expect(landFire.landFacilityDetails?.fuelSource.length).toBeGreaterThan(0);
    }
  });

  it('combines all Strait of Hormuz maritime ship fires and Middle East land fires in ALWAYS-ACTIVE feed', () => {
    expect(ALL_MIDDLE_EAST_AND_HORMUZ_FIRES.length).toBe(
      HORMUZ_MARITIME_FIRES.length + MIDDLE_EAST_LAND_FIRES.length
    );
    expect(ALL_MIDDLE_EAST_AND_HORMUZ_FIRES.length).toBeGreaterThanOrEqual(32);
  });

  it('provides live NASA EOSDIS FIRMS telemetry metadata with active satellite passes', () => {
    const meta = nasaFirmsService.getLiveMetadata(DETECTED_FIRES);
    expect(meta.sourceName).toContain('NASA FIRMS');
    expect(meta.feedStatus).toBe('CONNECTED');
    expect(meta.hormuzMaritimeCount).toBe(HORMUZ_MARITIME_FIRES.length);
    expect(meta.middleEastLandCount).toBe(MIDDLE_EAST_LAND_FIRES.length);
    expect(meta.maxFrpDetectedMw).toBeGreaterThan(800);
    expect(meta.hottestTempK).toBeGreaterThan(500);

    const passes = nasaFirmsService.getSatellitePasses();
    expect(passes.length).toBe(6);
    expect(passes.some(p => p.satellite.includes('NOAA-20'))).toBe(true);
    expect(passes.some(p => p.satellite.includes('NOAA-21'))).toBe(true);
    expect(passes.some(p => p.sensor.includes('MODIS'))).toBe(true);
    expect(passes.some(p => p.satellite.includes('Sentinel-3'))).toBe(true);
  });

  it('contains actionable malware and C2 detections with valid IPs and IOC hashes', () => {
    expect(DETECTED_MALWARE_C2.length).toBeGreaterThanOrEqual(6);
    for (const c2 of DETECTED_MALWARE_C2) {
      expect(c2.c2Ip).toMatch(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/);
      expect(c2.port).toBeGreaterThan(0);
      expect(c2.port).toBeLessThan(65536);
      expect(c2.activeBeacons).toBeGreaterThan(0);
      expect(c2.iocHash).toHaveLength(32);
      expect(c2.countermeasure.length).toBeGreaterThan(10);
    }
  });

  it('computes accurate RF/IP transport parameters for Telstar 11N (-37.5° lon)', () => {
    const london = { lat: 51.5074, lng: -0.1278 };
    const config = getTelstar11NTransportParams(london);

    expect(config.satelliteName).toBe('Telstar 11N');
    expect(config.orbitalSlot).toBe('37.5°W');
    expect(config.longitude).toBe(-37.5);
    expect(config.carrierAllocation.transponderId).toContain('Ku-T11N');
    expect(config.symbolRateAdjustment.nominalMsps).toBe(27.500);
    expect(config.polarizationSkewCalibration.crossPolIsolationDb).toBeGreaterThan(30);
  });

  it('tracks active AIS fleet in Strait of Hormuz with unique valid 9-digit numeric MMSIs and IMOs', () => {
    expect(HORMUZ_AIS_VESSELS.length).toBeGreaterThanOrEqual(12);
    const seenAisMmsis = new Set<string>();
    for (const v of HORMUZ_AIS_VESSELS) {
      expect(v.mmsi).toMatch(/^\d{9}$/);
      expect(seenAisMmsis.has(v.mmsi)).toBe(false);
      seenAisMmsis.add(v.mmsi);
      expect(v.imo.length).toBeGreaterThan(0);
      expect(v.name.length).toBeGreaterThan(0);
      expect(v.lat).toBeGreaterThanOrEqual(24.0);
      expect(v.lat).toBeLessThanOrEqual(28.0);
      expect(v.lng).toBeGreaterThanOrEqual(54.0);
      expect(v.lng).toBeLessThanOrEqual(58.0);
      expect(v.sogKnots).toBeGreaterThanOrEqual(0);
      expect(v.cogDegrees).toBeGreaterThanOrEqual(0);
      expect(v.cogDegrees).toBeLessThanOrEqual(360);
      expect(['ON_FIRE', 'CRITICAL_PROXIMITY', 'CAUTION', 'SAFE']).toContain(v.fireHazardStatus);
    }

    const seenFleetMmsis = new Set<string>();
    for (const fv of LIVE_AIS_FLEET) {
      expect(fv.mmsi).toMatch(/^\d{9}$/);
      expect(seenFleetMmsis.has(fv.mmsi)).toBe(false);
      seenFleetMmsis.add(fv.mmsi);
    }
  });

  it('defines Strait of Hormuz Traffic Separation Scheme (TSS) corridors and anchorage zones', () => {
    expect(HORMUZ_SHIPPING_LANES.length).toBeGreaterThanOrEqual(4);
    const inbound = HORMUZ_SHIPPING_LANES.find(l => l.laneType === 'TSS_INBOUND');
    const outbound = HORMUZ_SHIPPING_LANES.find(l => l.laneType === 'TSS_OUTBOUND');
    const anchorage = HORMUZ_SHIPPING_LANES.find(l => l.laneType === 'ANCHORAGE');

    expect(inbound).toBeDefined();
    expect(inbound?.points.length).toBeGreaterThanOrEqual(5);
    expect(outbound).toBeDefined();
    expect(outbound?.points.length).toBeGreaterThanOrEqual(5);
    expect(anchorage).toBeDefined();
  });

  it('calculates accurate proximity between AIS vessels and scopes peak FRP to maritime vessels rather than 890MW land flares', () => {
    const proximityVessels = computeVesselFireProximity(HORMUZ_AIS_VESSELS, ALL_MIDDLE_EAST_AND_HORMUZ_FIRES);
    expect(proximityVessels.length).toBe(HORMUZ_AIS_VESSELS.length);

    // Actively burning vessels should have distance 0 and status ON_FIRE
    const burning = proximityVessels.filter(v => v.fireHazardStatus === 'ON_FIRE');
    expect(burning.length).toBe(8);
    for (const b of burning) {
      expect(b.nearestFireDistanceNm).toBe(0.0);
      expect(b.nearestFireId).toBeDefined();
    }

    const peakMaritimeVesselFrp = proximityVessels.reduce((max, v) => Math.max(max, v.nearestFireFrp || 0), 0);
    expect(peakMaritimeVesselFrp).toBe(640);
    expect(peakMaritimeVesselFrp).toBeLessThan(890);

    // High risk proximity vessels should be within 3.5 nm
    const critical = proximityVessels.filter(v => v.fireHazardStatus === 'CRITICAL_PROXIMITY');
    expect(critical.length).toBeGreaterThanOrEqual(1);
    for (const c of critical) {
      expect(c.nearestFireDistanceNm).toBeLessThanOrEqual(3.5);
    }

    // Distance calculation sanity test
    const d = calculateDistanceNm(26.34, 56.41, 26.34, 56.41);
    expect(d).toBe(0);
    const d1Deg = calculateDistanceNm(26.0, 56.0, 27.0, 56.0);
    expect(d1Deg).toBeCloseTo(60, 0); // ~60 nautical miles per degree
  });
});

function aisEntryByName<T extends { name: string }>(arr: T[], name: string): T {
  const match = arr.find(item => item.name === name);
  if (!match) {
    throw new Error(`Expected AIS vessel "${name}" to exist`);
  }
  return match;
}
