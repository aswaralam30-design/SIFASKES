import { Router } from 'express';
import { getDb } from './db';
import { requireAuth, writeAuditLog, type AuthenticatedRequest } from './auth';
import {
  detectDuplicateFacility,
  normalizeConditionStatus,
  normalizeOperationalStatus,
  validateFacilityInput,
} from '../src/utils/inventoryValidation';
import { normalizeApillSystemType } from '../src/utils/apillSystem';
import type { FacilityRecord } from '../src/types';

export const facilitiesRouter = Router();

function toNullableNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function toNullableText(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function generateInventoryCode(
  db: ReturnType<typeof getDb>,
  catCode: string,
  yearHint?: number | null
): string {
  const year = yearHint || new Date().getFullYear();
  const prefix = `SIFASKES-${catCode}-${year}-`;
  const existing = db
    .prepare('SELECT inventory_code FROM facilities WHERE inventory_code LIKE ?')
    .all(`${prefix}%`) as Array<{ inventory_code: string }>;
  let maxSeq = 0;
  for (const row of existing) {
    const tail = row.inventory_code.slice(prefix.length);
    const num = Number(tail);
    if (Number.isInteger(num) && num > maxSeq) maxSeq = num;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function normalizePhaseDurationsJson(tl: Record<string, unknown>): string | null {
  const raw = tl.phase_durations_json ?? tl.phase_durations;
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || null;
  }
  if (Array.isArray(raw)) {
    return raw.length > 0 ? JSON.stringify(raw) : null;
  }
  return null;
}

function insertSubmoduleRecords(
  db: ReturnType<typeof getDb>,
  facilityId: number,
  cat: { code: string; module_key: string },
  name: string,
  locationName: string,
  conditionStatus: string,
  operationalStatus: string,
  body: Record<string, unknown>
): void {
  if (cat.module_key === 'apill') {
    const tl = (body.traffic_light as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO traffic_lights (
        facility_id, intersection_name, intersection_type, intersection_legs, pole_count, lamp_count,
        controller_type, controller_brand_model, phase_count, cycle_time_sec, phase_durations_json, timing_mode,
        installation_year, physical_condition, electrical_condition, network_condition, operational_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      facilityId,
      toNullableText(tl.intersection_name) || locationName,
      toNullableText(tl.intersection_type) || 'Bersinyal',
      toNullableNumber(tl.intersection_legs),
      toNullableNumber(tl.pole_count),
      toNullableNumber(tl.lamp_count),
      normalizeApillSystemType(tl.controller_type) || toNullableText(tl.controller_type),
      toNullableText(tl.controller_brand_model),
      toNullableNumber(tl.phase_count),
      toNullableNumber(tl.cycle_time_sec),
      normalizePhaseDurationsJson(tl),
      toNullableText(tl.timing_mode),
      toNullableNumber(tl.installation_year ?? body.installation_year),
      toNullableText(tl.physical_condition) || conditionStatus,
      toNullableText(tl.electrical_condition),
      toNullableText(tl.network_condition),
      String(tl.operational_status || operationalStatus)
    );
  } else if (cat.module_key === 'cctv' || cat.code === 'CCTV') {
    const cam = (body.cctv_camera as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO cctv_cameras (
        facility_id, apill_facility_id, camera_name, ip_address, nvr_name,
        channel_number, rtsp_endpoint, connection_status, camera_condition, outage_history
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      facilityId,
      toNullableNumber(cam.apill_facility_id),
      toNullableText(cam.camera_name) || name,
      toNullableText(cam.ip_address),
      toNullableText(cam.nvr_name),
      toNullableText(cam.channel_number),
      toNullableText(cam.rtsp_endpoint),
      String(cam.connection_status || 'Belum Terhubung / Offline'),
      String(cam.camera_condition || conditionStatus),
      toNullableText(cam.outage_history)
    );
  } else if (cat.module_key === 'zoss') {
    const zoss = (body.zoss_location as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO zoss_locations (facility_id, school_name, road_name, construction_year)
       VALUES (?, ?, ?, ?)`
    ).run(
      facilityId,
      toNullableText(zoss.school_name) || name,
      toNullableText(zoss.road_name) || locationName,
      toNullableNumber(zoss.construction_year ?? body.installation_year)
    );
  } else if (cat.module_key === 'pju_conventional') {
    const cp = (body.conventional_pju as Record<string, unknown>) || {};
    const pjuCode = toNullableText(cp.pju_code) || `PJUK-${String(facilityId).padStart(4, '0')}`;
    const cpInfo = db
      .prepare(
        `INSERT INTO conventional_pju (
          facility_id, pju_code, installation_year, pole_count, lit_road_length_m,
          pole_spacing_m, pole_height_m, pole_type, pole_condition,
          operational_status, power_source_condition, operating_hours_info,
          electricity_cost_info, last_inspection_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        facilityId,
        pjuCode,
        toNullableNumber(cp.installation_year ?? body.installation_year),
        toNullableNumber(cp.pole_count),
        toNullableNumber(cp.lit_road_length_m),
        toNullableNumber(cp.pole_spacing_m),
        toNullableNumber(cp.pole_height_m),
        toNullableText(cp.pole_type),
        toNullableText(cp.pole_condition),
        String(cp.operational_status || 'Belum Diperiksa'),
        toNullableText(cp.power_source_condition),
        toNullableText(cp.operating_hours_info),
        toNullableText(cp.electricity_cost_info),
        toNullableText(cp.last_inspection_date ?? body.last_inspection_date)
      );
    const cpjuId = Number(cpInfo.lastInsertRowid);
    const pnl = (body.conventional_pju_panel as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO conventional_pju_panels (
        conventional_pju_id, pln_customer_id, installed_power_va, nominal_voltage,
        phase_system, distribution_panel, mcb_type_capacity, cable_type_size,
        grounding_system, protection_system, control_system, panel_condition
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      cpjuId,
      toNullableText(pnl.pln_customer_id),
      toNullableNumber(pnl.installed_power_va),
      toNullableText(pnl.nominal_voltage),
      toNullableText(pnl.phase_system),
      toNullableText(pnl.distribution_panel),
      toNullableText(pnl.mcb_type_capacity),
      toNullableText(pnl.cable_type_size),
      toNullableText(pnl.grounding_system),
      toNullableText(pnl.protection_system),
      toNullableText(pnl.control_system),
      toNullableText(pnl.panel_condition)
    );
    const lmp = (body.conventional_pju_lamp as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO conventional_pju_lamps (
        conventional_pju_id, lamp_type, brand_type, lamp_power_watt, lamps_per_pole,
        armature_condition, driver_ballast_condition, reflector_cover_condition, lighting_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      cpjuId,
      toNullableText(lmp.lamp_type),
      toNullableText(lmp.brand_type),
      toNullableNumber(lmp.lamp_power_watt),
      toNullableNumber(lmp.lamps_per_pole),
      toNullableText(lmp.armature_condition),
      toNullableText(lmp.driver_ballast_condition),
      toNullableText(lmp.reflector_cover_condition),
      String(lmp.lighting_status || 'Belum Diperiksa')
    );
  } else if (cat.module_key === 'pju_solar') {
    const sp = (body.solar_pju as Record<string, unknown>) || {};
    const pjuCode = toNullableText(sp.pju_code) || `PJUTS-${String(facilityId).padStart(4, '0')}`;
    const spInfo = db
      .prepare(
        `INSERT INTO solar_pju (
          facility_id, pju_code, installation_year, unit_count, pole_spacing_m,
          pole_height_m, pole_type, pole_condition, operational_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        facilityId,
        pjuCode,
        toNullableNumber(sp.installation_year ?? body.installation_year),
        toNullableNumber(sp.unit_count ?? body.unit_count),
        toNullableNumber(sp.pole_spacing_m),
        toNullableNumber(sp.pole_height_m),
        toNullableText(sp.pole_type),
        toNullableText(sp.pole_condition),
        String(sp.operational_status || 'Belum Diperiksa')
      );
    const spjuId = Number(spInfo.lastInsertRowid);
    const pnl = (body.solar_pju_panel as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO solar_pju_panels (
        solar_pju_id, panel_type, brand_model, capacity_wp, panel_count,
        voltage_current_info, orientation_direction, tilt_angle_deg,
        surface_condition, cable_connector_condition, mounting_condition
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      spjuId,
      toNullableText(pnl.panel_type),
      toNullableText(pnl.brand_model),
      toNullableNumber(pnl.capacity_wp),
      toNullableNumber(pnl.panel_count),
      toNullableText(pnl.voltage_current_info),
      toNullableText(pnl.orientation_direction),
      toNullableNumber(pnl.tilt_angle_deg),
      toNullableText(pnl.surface_condition),
      toNullableText(pnl.cable_connector_condition),
      toNullableText(pnl.mounting_condition)
    );
    const bat = (body.solar_pju_battery as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO solar_pju_batteries (
        solar_pju_id, battery_type, brand_model, voltage_v, capacity_ah, capacity_wh,
        installation_year, battery_condition, charging_status, terminal_condition, replacement_history
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      spjuId,
      toNullableText(bat.battery_type),
      toNullableText(bat.brand_model),
      toNullableNumber(bat.voltage_v),
      toNullableNumber(bat.capacity_ah),
      toNullableNumber(bat.capacity_wh),
      toNullableNumber(bat.installation_year),
      toNullableText(bat.battery_condition),
      toNullableText(bat.charging_status),
      toNullableText(bat.terminal_condition),
      toNullableText(bat.replacement_history)
    );
    const ctrl = (body.solar_pju_controller as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO solar_pju_controllers (
        solar_pju_id, controller_type, brand_model, system_voltage_v, current_capacity_a,
        charging_status, controller_condition, fault_history
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      spjuId,
      toNullableText(ctrl.controller_type),
      toNullableText(ctrl.brand_model),
      toNullableNumber(ctrl.system_voltage_v),
      toNullableNumber(ctrl.current_capacity_a),
      toNullableText(ctrl.charging_status),
      toNullableText(ctrl.controller_condition),
      toNullableText(ctrl.fault_history)
    );
    const lmp = (body.solar_pju_lamp as Record<string, unknown>) || {};
    db.prepare(
      `INSERT INTO solar_pju_lamps (
        solar_pju_id, led_type, brand_model, lamp_power_watt, lamp_count,
        on_schedule, nightly_duration_hours, auto_control_system, light_sensor,
        motion_sensor, battery_autonomy_hours, lighting_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      spjuId,
      toNullableText(lmp.led_type),
      toNullableText(lmp.brand_model),
      toNullableNumber(lmp.lamp_power_watt),
      toNullableNumber(lmp.lamp_count),
      toNullableText(lmp.on_schedule),
      toNullableNumber(lmp.nightly_duration_hours),
      toNullableText(lmp.auto_control_system),
      toNullableText(lmp.light_sensor),
      toNullableText(lmp.motion_sensor),
      toNullableNumber(lmp.battery_autonomy_hours),
      String(lmp.lighting_status || 'Belum Diperiksa')
    );
  }
}

function upsertSubmoduleRecords(
  db: ReturnType<typeof getDb>,
  facilityId: number,
  cat: { code: string; module_key: string },
  name: string,
  locationName: string,
  conditionStatus: string,
  operationalStatus: string,
  body: Record<string, unknown>
): void {
  const hasAnySubPayload = Boolean(
    body.traffic_light ||
      body.cctv_camera ||
      body.zoss_location ||
      body.conventional_pju ||
      body.conventional_pju_panel ||
      body.conventional_pju_lamp ||
      body.solar_pju ||
      body.solar_pju_panel ||
      body.solar_pju_battery ||
      body.solar_pju_controller ||
      body.solar_pju_lamp
  );
  if (!hasAnySubPayload) return;

  if (cat.module_key === 'apill' && body.traffic_light) {
    const tl = body.traffic_light as Record<string, unknown>;
    const exists = db.prepare('SELECT id FROM traffic_lights WHERE facility_id = ?').get(facilityId) as
      | { id: number }
      | undefined;
    if (!exists) {
      insertSubmoduleRecords(db, facilityId, cat, name, locationName, conditionStatus, operationalStatus, body);
      return;
    }
    db.prepare(
      `UPDATE traffic_lights SET
        intersection_name = COALESCE(?, intersection_name),
        intersection_type = COALESCE(?, intersection_type),
        intersection_legs = ?,
        pole_count = ?,
        lamp_count = ?,
        controller_type = ?,
        controller_brand_model = ?,
        phase_count = ?,
        cycle_time_sec = ?,
        phase_durations_json = ?,
        timing_mode = ?,
        physical_condition = ?,
        operational_status = ?
       WHERE facility_id = ?`
    ).run(
      toNullableText(tl.intersection_name) || locationName,
      toNullableText(tl.intersection_type) || 'Bersinyal',
      toNullableNumber(tl.intersection_legs),
      toNullableNumber(tl.pole_count),
      toNullableNumber(tl.lamp_count),
      normalizeApillSystemType(tl.controller_type) || toNullableText(tl.controller_type),
      toNullableText(tl.controller_brand_model),
      toNullableNumber(tl.phase_count),
      toNullableNumber(tl.cycle_time_sec),
      normalizePhaseDurationsJson(tl),
      toNullableText(tl.timing_mode),
      toNullableText(tl.physical_condition) || conditionStatus,
      String(tl.operational_status || operationalStatus),
      facilityId
    );
  } else if (cat.module_key === 'cctv' || cat.code === 'CCTV') {
    if (body.cctv_camera) {
      const cam = body.cctv_camera as Record<string, unknown>;
      const existingCam = db
        .prepare('SELECT id, apill_facility_id FROM cctv_cameras WHERE facility_id = ? ORDER BY id ASC LIMIT 1')
        .get(facilityId) as { id: number; apill_facility_id: number | null } | undefined;
      const nextApillId =
        cam.apill_facility_id !== undefined
          ? toNullableNumber(cam.apill_facility_id)
          : existingCam?.apill_facility_id ?? null;
      if (existingCam) {
        db.prepare(
          `UPDATE cctv_cameras SET
            apill_facility_id = ?,
            camera_name = COALESCE(?, camera_name),
            ip_address = ?,
            nvr_name = ?,
            channel_number = ?,
            rtsp_endpoint = ?,
            connection_status = ?,
            camera_condition = ?
           WHERE id = ?`
        ).run(
          nextApillId,
          toNullableText(cam.camera_name) || name,
          toNullableText(cam.ip_address),
          toNullableText(cam.nvr_name),
          toNullableText(cam.channel_number),
          toNullableText(cam.rtsp_endpoint),
          String(cam.connection_status || 'Belum Terhubung / Offline'),
          String(cam.camera_condition || conditionStatus),
          existingCam.id
        );
      } else {
        db.prepare(
          `INSERT INTO cctv_cameras (
            facility_id, apill_facility_id, camera_name, ip_address, nvr_name,
            channel_number, rtsp_endpoint, connection_status, camera_condition
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          facilityId,
          nextApillId,
          toNullableText(cam.camera_name) || name,
          toNullableText(cam.ip_address),
          toNullableText(cam.nvr_name),
          toNullableText(cam.channel_number),
          toNullableText(cam.rtsp_endpoint),
          String(cam.connection_status || 'Belum Terhubung / Offline'),
          String(cam.camera_condition || conditionStatus)
        );
      }
    }
  } else if (cat.module_key === 'zoss' && body.zoss_location) {
    const zoss = body.zoss_location as Record<string, unknown>;
    const exists = db.prepare('SELECT id FROM zoss_locations WHERE facility_id = ?').get(facilityId) as
      | { id: number }
      | undefined;
    if (!exists) {
      insertSubmoduleRecords(db, facilityId, cat, name, locationName, conditionStatus, operationalStatus, body);
      return;
    }
    db.prepare(
      `UPDATE zoss_locations SET
        school_name = COALESCE(?, school_name),
        road_name = COALESCE(?, road_name),
        construction_year = ?
       WHERE facility_id = ?`
    ).run(
      toNullableText(zoss.school_name) || name,
      toNullableText(zoss.road_name) || locationName,
      toNullableNumber(zoss.construction_year ?? body.installation_year),
      facilityId
    );
  } else if (cat.module_key === 'pju_conventional') {
    let cpju = db.prepare('SELECT id FROM conventional_pju WHERE facility_id = ?').get(facilityId) as
      | { id: number }
      | undefined;
    if (!cpju) {
      insertSubmoduleRecords(db, facilityId, cat, name, locationName, conditionStatus, operationalStatus, body);
      return;
    }
    if (body.conventional_pju) {
      const cp = body.conventional_pju as Record<string, unknown>;
      db.prepare(
        `UPDATE conventional_pju SET
          pju_code = COALESCE(?, pju_code),
          pole_count = ?,
          lit_road_length_m = ?,
          pole_height_m = ?,
          pole_type = ?,
          operational_status = ?
         WHERE id = ?`
      ).run(
        toNullableText(cp.pju_code),
        toNullableNumber(cp.pole_count),
        toNullableNumber(cp.lit_road_length_m),
        toNullableNumber(cp.pole_height_m),
        toNullableText(cp.pole_type),
        String(cp.operational_status || operationalStatus),
        cpju.id
      );
    }
    if (body.conventional_pju_panel) {
      const pnl = body.conventional_pju_panel as Record<string, unknown>;
      const pnlExists = db
        .prepare('SELECT id FROM conventional_pju_panels WHERE conventional_pju_id = ?')
        .get(cpju.id);
      if (pnlExists) {
        db.prepare(
          `UPDATE conventional_pju_panels SET
            pln_customer_id = ?, installed_power_va = ?, panel_condition = ?
           WHERE conventional_pju_id = ?`
        ).run(
          toNullableText(pnl.pln_customer_id),
          toNullableNumber(pnl.installed_power_va),
          toNullableText(pnl.panel_condition),
          cpju.id
        );
      } else {
        db.prepare(
          `INSERT INTO conventional_pju_panels (conventional_pju_id, pln_customer_id, installed_power_va, panel_condition)
           VALUES (?, ?, ?, ?)`
        ).run(cpju.id, toNullableText(pnl.pln_customer_id), toNullableNumber(pnl.installed_power_va), toNullableText(pnl.panel_condition));
      }
    }
    if (body.conventional_pju_lamp) {
      const lmp = body.conventional_pju_lamp as Record<string, unknown>;
      const lmpExists = db
        .prepare('SELECT id FROM conventional_pju_lamps WHERE conventional_pju_id = ?')
        .get(cpju.id);
      if (lmpExists) {
        db.prepare(
          `UPDATE conventional_pju_lamps SET
            lamp_type = ?, brand_type = ?, lamp_power_watt = ?, lighting_status = ?
           WHERE conventional_pju_id = ?`
        ).run(
          toNullableText(lmp.lamp_type),
          toNullableText(lmp.brand_type),
          toNullableNumber(lmp.lamp_power_watt),
          String(lmp.lighting_status || operationalStatus),
          cpju.id
        );
      } else {
        db.prepare(
          `INSERT INTO conventional_pju_lamps (conventional_pju_id, lamp_type, brand_type, lamp_power_watt, lighting_status)
           VALUES (?, ?, ?, ?, ?)`
        ).run(cpju.id, toNullableText(lmp.lamp_type), toNullableText(lmp.brand_type), toNullableNumber(lmp.lamp_power_watt), String(lmp.lighting_status || operationalStatus));
      }
    }
  } else if (cat.module_key === 'pju_solar') {
    let spju = db.prepare('SELECT id FROM solar_pju WHERE facility_id = ?').get(facilityId) as
      | { id: number }
      | undefined;
    if (!spju) {
      insertSubmoduleRecords(db, facilityId, cat, name, locationName, conditionStatus, operationalStatus, body);
      return;
    }
    if (body.solar_pju) {
      const sp = body.solar_pju as Record<string, unknown>;
      db.prepare(
        `UPDATE solar_pju SET
          pju_code = COALESCE(?, pju_code),
          unit_count = ?,
          pole_height_m = ?,
          pole_type = ?,
          operational_status = ?
         WHERE id = ?`
      ).run(
        toNullableText(sp.pju_code),
        toNullableNumber(sp.unit_count),
        toNullableNumber(sp.pole_height_m),
        toNullableText(sp.pole_type),
        String(sp.operational_status || operationalStatus),
        spju.id
      );
    }
    if (body.solar_pju_panel) {
      const pnl = body.solar_pju_panel as Record<string, unknown>;
      const pnlExists = db.prepare('SELECT id FROM solar_pju_panels WHERE solar_pju_id = ?').get(spju.id);
      if (pnlExists) {
        db.prepare(
          `UPDATE solar_pju_panels SET panel_type = ?, capacity_wp = ?, brand_model = ? WHERE solar_pju_id = ?`
        ).run(toNullableText(pnl.panel_type), toNullableNumber(pnl.capacity_wp), toNullableText(pnl.brand_model), spju.id);
      }
    }
    if (body.solar_pju_battery) {
      const bat = body.solar_pju_battery as Record<string, unknown>;
      const batExists = db.prepare('SELECT id FROM solar_pju_batteries WHERE solar_pju_id = ?').get(spju.id);
      if (batExists) {
        db.prepare(
          `UPDATE solar_pju_batteries SET battery_type = ?, voltage_v = ?, capacity_ah = ? WHERE solar_pju_id = ?`
        ).run(toNullableText(bat.battery_type), toNullableNumber(bat.voltage_v), toNullableNumber(bat.capacity_ah), spju.id);
      }
    }
    if (body.solar_pju_controller) {
      const ctrl = body.solar_pju_controller as Record<string, unknown>;
      const ctrlExists = db.prepare('SELECT id FROM solar_pju_controllers WHERE solar_pju_id = ?').get(spju.id);
      if (ctrlExists) {
        db.prepare(
          `UPDATE solar_pju_controllers SET controller_type = ?, system_voltage_v = ?, current_capacity_a = ? WHERE solar_pju_id = ?`
        ).run(toNullableText(ctrl.controller_type), toNullableNumber(ctrl.system_voltage_v), toNullableNumber(ctrl.current_capacity_a), spju.id);
      }
    }
    if (body.solar_pju_lamp) {
      const lmp = body.solar_pju_lamp as Record<string, unknown>;
      const lmpExists = db.prepare('SELECT id FROM solar_pju_lamps WHERE solar_pju_id = ?').get(spju.id);
      if (lmpExists) {
        db.prepare(
          `UPDATE solar_pju_lamps SET led_type = ?, lamp_power_watt = ?, lighting_status = ? WHERE solar_pju_id = ?`
        ).run(toNullableText(lmp.led_type), toNullableNumber(lmp.lamp_power_watt), String(lmp.lighting_status || operationalStatus), spju.id);
      }
    }
  }
}

function queryFacilitiesBase(db: ReturnType<typeof getDb>) {
  return db
    .prepare(
      `SELECT f.*, fc.code AS category_code, fc.name AS category_name, fc.module_key,
              fs.code AS subcategory_code, fs.name AS subcategory_name,
              l.location_name, d.name AS district_name,
              rs.segment_number, rs.segment_name,
              io.name AS asset_owner_name,
              im.name AS managing_institution_name,
              imt.name AS maintenance_institution_name
       FROM facilities f
       INNER JOIN facility_categories fc ON fc.id = f.category_id
       LEFT JOIN facility_subcategories fs ON fs.id = f.subcategory_id
       INNER JOIN locations l ON l.id = f.location_id
       INNER JOIN districts d ON d.id = f.district_id
       LEFT JOIN road_segments rs ON rs.id = f.road_segment_id
       INNER JOIN institutions io ON io.id = f.asset_owner_id
       INNER JOIN institutions im ON im.id = f.managing_institution_id
       INNER JOIN institutions imt ON imt.id = f.maintenance_institution_id
       ORDER BY f.updated_at DESC, f.id DESC`
    )
    .all() as Array<Record<string, unknown>>;
}

facilitiesRouter.get('/facilities', requireAuth(), (req, res) => {
  const db = getDb();
  const rows = queryFacilitiesBase(db);
  const moduleKey = typeof req.query.module === 'string' ? req.query.module : null;
  const filtered = moduleKey ? rows.filter((r) => r.module_key === moduleKey) : rows;

  const historyStmt = db.prepare(
    'SELECT * FROM facility_history WHERE facility_id = ? ORDER BY created_at DESC, id DESC LIMIT 50'
  );

  const enriched = filtered.map((fac) => {
    const id = Number(fac.id);
    fac.history = historyStmt.all(id);
    if (fac.module_key === 'apill') {
      fac.traffic_light = db.prepare('SELECT * FROM traffic_lights WHERE facility_id = ?').get(id) || null;
    } else if (fac.module_key === 'cctv' || fac.category_code === 'CCTV') {
      fac.cctv_cameras = db
        .prepare(
          `SELECT
             c.*,
             af.inventory_code AS apill_inventory_code,
             af.name AS apill_intersection_name,
             tl.controller_type AS apill_system_type,
             ad.name AS apill_district_name
           FROM cctv_cameras c
           LEFT JOIN facilities af ON af.id = c.apill_facility_id
           LEFT JOIN traffic_lights tl ON tl.facility_id = af.id
           LEFT JOIN districts ad ON ad.id = af.district_id
           WHERE c.facility_id = ?`
        )
        .all(id);
    } else if (fac.module_key === 'zoss') {
      const zoss = db.prepare('SELECT * FROM zoss_locations WHERE facility_id = ?').get(id) as
        | { id: number }
        | undefined;
      fac.zoss_location = zoss || null;
      fac.zoss_items = zoss
        ? db.prepare('SELECT * FROM zoss_facility_items WHERE zoss_location_id = ?').all(zoss.id)
        : [];
    } else if (fac.module_key === 'pju_conventional') {
      const cpju = db.prepare('SELECT * FROM conventional_pju WHERE facility_id = ?').get(id) as
        | { id: number }
        | undefined;
      fac.conventional_pju = cpju || null;
      if (cpju) {
        fac.conventional_pju_panel =
          db.prepare('SELECT * FROM conventional_pju_panels WHERE conventional_pju_id = ?').get(cpju.id) || null;
        fac.conventional_pju_lamp =
          db.prepare('SELECT * FROM conventional_pju_lamps WHERE conventional_pju_id = ?').get(cpju.id) || null;
      }
    } else if (fac.module_key === 'pju_solar') {
      const spju = db.prepare('SELECT * FROM solar_pju WHERE facility_id = ?').get(id) as
        | { id: number }
        | undefined;
      fac.solar_pju = spju || null;
      if (spju) {
        fac.solar_pju_panel =
          db.prepare('SELECT * FROM solar_pju_panels WHERE solar_pju_id = ?').get(spju.id) || null;
        fac.solar_pju_battery =
          db.prepare('SELECT * FROM solar_pju_batteries WHERE solar_pju_id = ?').get(spju.id) || null;
        fac.solar_pju_controller =
          db.prepare('SELECT * FROM solar_pju_controllers WHERE solar_pju_id = ?').get(spju.id) || null;
        fac.solar_pju_lamp =
          db.prepare('SELECT * FROM solar_pju_lamps WHERE solar_pju_id = ?').get(spju.id) || null;
      }
    }
    return fac;
  });

  res.json({ facilities: enriched });
});

facilitiesRouter.get('/facilities/integrity-check', requireAuth(), (_req, res) => {
  const db = getDb();
  const rows = queryFacilitiesBase(db) as unknown as FacilityRecord[];
  const issues: Array<{
    facility_id: number;
    inventory_code: string;
    name: string;
    district_name: string;
    issue_type: 'duplicate' | 'unverified_road' | 'missing_coordinates' | 'missing_subcategory' | 'incomplete_metadata';
    severity: 'Tinggi' | 'Sedang' | 'Rendah';
    description: string;
  }> = [];

  for (const fac of rows) {
    const dup = detectDuplicateFacility(
      {
        inventory_code: fac.inventory_code,
        name: fac.name,
        category_id: fac.category_id,
        district_id: fac.district_id,
        road_segment_id: fac.road_segment_id,
        location_name: fac.location_name,
        latitude: fac.latitude,
        longitude: fac.longitude,
      },
      rows,
      fac.id
    );
    if (dup.matches.length > 0) {
      issues.push({
        facility_id: fac.id,
        inventory_code: fac.inventory_code,
        name: fac.name,
        district_name: fac.district_name,
        issue_type: 'duplicate',
        severity: 'Tinggi',
        description: `${dup.matches[0].reason} (${dup.matches[0].inventory_code})`,
      });
    }
    if (!fac.road_segment_id || fac.road_verification_status === 'Belum Terverifikasi') {
      issues.push({
        facility_id: fac.id,
        inventory_code: fac.inventory_code,
        name: fac.name,
        district_name: fac.district_name,
        issue_type: 'unverified_road',
        severity: 'Sedang',
        description: 'Belum terhubung ke master ruas jalan nasional Sulawesi Selatan (status: Belum Terverifikasi).',
      });
    }
    if (fac.latitude === null || fac.longitude === null) {
      issues.push({
        facility_id: fac.id,
        inventory_code: fac.inventory_code,
        name: fac.name,
        district_name: fac.district_name,
        issue_type: 'missing_coordinates',
        severity: 'Sedang',
        description: 'Titik koordinat lintang/bujur belum dilengkapi.',
      });
    }
    if (!fac.subcategory_id) {
      issues.push({
        facility_id: fac.id,
        inventory_code: fac.inventory_code,
        name: fac.name,
        district_name: fac.district_name,
        issue_type: 'missing_subcategory',
        severity: 'Rendah',
        description: 'Subkategori perlengkapan belum dipilih.',
      });
    }
    if (!fac.procurement_year || !fac.surveyor_name) {
      issues.push({
        facility_id: fac.id,
        inventory_code: fac.inventory_code,
        name: fac.name,
        district_name: fac.district_name,
        issue_type: 'incomplete_metadata',
        severity: 'Rendah',
        description: 'Tahun pengadaan atau nama petugas pendata masih kosong.',
      });
    }
  }

  res.json({
    summary: {
      total_assets: rows.length,
      total_issues: issues.length,
      duplicates: issues.filter((i) => i.issue_type === 'duplicate').length,
      unverified_roads: issues.filter((i) => i.issue_type === 'unverified_road').length,
      missing_coordinates: issues.filter((i) => i.issue_type === 'missing_coordinates').length,
      missing_subcategories: issues.filter((i) => i.issue_type === 'missing_subcategory').length,
      incomplete_metadata: issues.filter((i) => i.issue_type === 'incomplete_metadata').length,
    },
    issues,
  });
});

facilitiesRouter.post(
  '/facilities',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const name = String(req.body?.name || '').trim();
    const categoryId = Number(req.body?.category_id);
    const subcategoryId = toNullableNumber(req.body?.subcategory_id);
    const province = toNullableText(req.body?.province) || 'Sulawesi Selatan';
    const districtId = Number(req.body?.district_id);
    const subdistrict = toNullableText(req.body?.subdistrict);
    const locationName = String(req.body?.location_name || '').trim();
    const roadSegmentId = toNullableNumber(req.body?.road_segment_id);
    const sta = toNullableText(req.body?.sta);
    const latitude = toNullableNumber(req.body?.latitude);
    const longitude = toNullableNumber(req.body?.longitude);
    const procurementYear = toNullableNumber(req.body?.procurement_year);
    const installationYear = toNullableNumber(req.body?.installation_year);
    const unitCount = Math.max(1, Math.round(Number(req.body?.unit_count || 1)));
    const unitLabel = toNullableText(req.body?.unit_label) || 'Unit';
    const brandModel = toNullableText(req.body?.brand_model);
    const technicalSpecs = toNullableText(req.body?.technical_specs);
    const lastInspectionDate = toNullableText(req.body?.last_inspection_date);
    const surveyorName = toNullableText(req.body?.surveyor_name) || req.user!.full_name;
    const assetOwnerId = Number(req.body?.asset_owner_id || 1);
    const managingInstitutionId = Number(req.body?.managing_institution_id || 1);
    const maintenanceInstitutionId = Number(req.body?.maintenance_institution_id || 1);

    const validation = validateFacilityInput({
      name,
      category_id: categoryId,
      district_id: districtId,
      location_name: locationName,
      unit_count: unitCount,
      procurement_year: procurementYear,
      installation_year: installationYear,
      latitude,
      longitude,
    });
    if (!validation.valid) {
      res.status(400).json({ error: validation.errors[0] });
      return;
    }

    const cat = db.prepare('SELECT id, code, module_key FROM facility_categories WHERE id = ?').get(categoryId) as
      | { id: number; code: string; module_key: string }
      | undefined;
    if (!cat) {
      res.status(400).json({ error: 'Kategori fasilitas tidak valid.' });
      return;
    }

    if (subcategoryId) {
      const subcat = db
        .prepare('SELECT id FROM facility_subcategories WHERE id = ? AND category_id = ?')
        .get(subcategoryId, categoryId);
      if (!subcat) {
        res.status(400).json({ error: 'Subkategori tidak sesuai dengan kategori perlengkapan yang dipilih.' });
        return;
      }
    }

    if (cat.code === 'CCTV') {
      const camPayload = (req.body?.cctv_camera || {}) as Record<string, unknown>;
      const apillId = toNullableNumber(camPayload.apill_facility_id);
      if (!apillId) {
        res.status(400).json({
          error: 'Persimpangan APILL yang sudah bersistem ATCS atau SEMI ATCS wajib dipilih untuk unit CCTV.',
        });
        return;
      }
      const linkedApill = db
        .prepare(
          `SELECT f.id, fc.code AS category_code, tl.controller_type
           FROM facilities f
           INNER JOIN facility_categories fc ON fc.id = f.category_id
           LEFT JOIN traffic_lights tl ON tl.facility_id = f.id
           WHERE f.id = ?`
        )
        .get(apillId) as { id: number; category_code: string; controller_type: string | null } | undefined;
      const ctrl = String(linkedApill?.controller_type || '').trim().toUpperCase();
      if (!linkedApill || linkedApill.category_code !== 'APILL' || (ctrl !== 'ATCS' && ctrl !== 'SEMI ATCS')) {
        res.status(400).json({
          error: 'CCTV hanya dapat dihubungkan ke persimpangan APILL yang bersistem ATCS atau SEMI ATCS.',
        });
        return;
      }
    }

    let roadVerificationStatus: 'Terverifikasi' | 'Belum Terverifikasi' = 'Belum Terverifikasi';
    if (roadSegmentId) {
      const road = db
        .prepare('SELECT id, verification_status FROM road_segments WHERE id = ?')
        .get(roadSegmentId) as { id: number; verification_status: string } | undefined;
      if (!road) {
        res.status(400).json({ error: 'Ruas jalan referensi tidak ditemukan.' });
        return;
      }
      roadVerificationStatus = road.verification_status === 'Terverifikasi' ? 'Terverifikasi' : 'Belum Terverifikasi';
    }

    const conditionStatus = normalizeConditionStatus(req.body?.condition_status, 'Baik');
    const operationalStatus = normalizeOperationalStatus(req.body?.operational_status, conditionStatus);

    const customCode = toNullableText(req.body?.inventory_code);
    const generatedCode = customCode || generateInventoryCode(db, cat.code, procurementYear);

    const existingRows = queryFacilitiesBase(db) as unknown as FacilityRecord[];
    const dupCheck = detectDuplicateFacility(
      {
        inventory_code: generatedCode,
        name,
        category_id: categoryId,
        district_id: districtId,
        road_segment_id: roadSegmentId,
        location_name: locationName,
        latitude,
        longitude,
      },
      existingRows
    );

    if (dupCheck.hasExactCode) {
      res.status(409).json({ error: `Kode inventarisasi '${generatedCode}' sudah digunakan.` });
      return;
    }

    if (dupCheck.matches.length > 0 && !req.body?.allow_duplicate) {
      res.status(409).json({
        error: `Terindikasi potensi data duplikat: ${dupCheck.matches[0].reason} (${dupCheck.matches[0].inventory_code}).`,
        duplicate_warning: true,
        matches: dupCheck.matches,
      });
      return;
    }

    const duplicateFlagNote =
      dupCheck.matches.length > 0
        ? `Disimpan dengan penanda potensi duplikat terhadap ${dupCheck.matches.map((m) => m.inventory_code).join(', ')}`
        : null;

    const locInfo = db
      .prepare(
        `INSERT INTO locations (district_id, road_segment_id, location_name, sta, latitude, longitude, address_detail)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(districtId, roadSegmentId, locationName, sta, latitude, longitude, toNullableText(req.body?.notes));
    const locationId = Number(locInfo.lastInsertRowid);

    const facInfo = db
      .prepare(
        `INSERT INTO facilities (
          inventory_code, name, category_id, subcategory_id, location_id,
          province, district_id, subdistrict, road_segment_id, road_verification_status,
          sta, latitude, longitude, procurement_year, installation_year,
          unit_count, unit_label, brand_model, technical_specs,
          condition_status, operational_status, last_inspection_date, surveyor_name, duplicate_flag_note,
          asset_owner_id, managing_institution_id, maintenance_institution_id,
          bptd_authority_status, budget_source, asset_control_status,
          inventory_status, verification_status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        generatedCode,
        name,
        categoryId,
        subcategoryId,
        locationId,
        province,
        districtId,
        subdistrict,
        roadSegmentId,
        roadVerificationStatus,
        sta,
        latitude,
        longitude,
        procurementYear,
        installationYear,
        unitCount,
        unitLabel,
        brandModel,
        technicalSpecs,
        conditionStatus,
        operationalStatus,
        lastInspectionDate,
        surveyorName,
        duplicateFlagNote,
        assetOwnerId,
        managingInstitutionId,
        maintenanceInstitutionId,
        req.body?.bptd_authority_status || 'Kewenangan Penuh BPTD',
        toNullableText(req.body?.budget_source),
        req.body?.asset_control_status || 'Aset Milik BPTD',
        req.body?.inventory_status || 'Terdata',
        req.body?.verification_status || 'Belum Diverifikasi',
        toNullableText(req.body?.notes),
        req.user!.id
      );
    const facilityId = Number(facInfo.lastInsertRowid);

    insertSubmoduleRecords(
      db,
      facilityId,
      cat,
      name,
      locationName,
      conditionStatus,
      operationalStatus,
      req.body || {}
    );

    db.prepare(
      `INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by, changed_by_name)
       VALUES (?, 'Inventarisasi Awal', ?, ?, ?, ?)`
    ).run(
      facilityId,
      `Inventarisasi baru ${generatedCode} (${conditionStatus} / ${operationalStatus})`,
      JSON.stringify({
        inventory_code: generatedCode,
        name,
        condition_status: conditionStatus,
        operational_status: operationalStatus,
        road_verification_status: roadVerificationStatus,
      }),
      req.user!.id,
      req.user!.full_name
    );

    writeAuditLog({
      user: req.user,
      activity_type: 'Tambah Fasilitas',
      entity_type: 'facilities',
      entity_id: facilityId,
      summary: `Menambah fasilitas ${generatedCode} (${name})`,
      ip_address: req.ip,
    });

    res.status(201).json({
      id: facilityId,
      inventory_code: generatedCode,
      road_verification_status: roadVerificationStatus,
      warnings: validation.warnings,
    });
  }
);

facilitiesRouter.post(
  '/facilities/import',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rows = Array.isArray(req.body?.rows) ? (req.body.rows as Array<Record<string, unknown>>) : [];
    const skipDuplicates = req.body?.skip_duplicates !== false;
    const importSource =
      String(req.body?.import_source || '').trim() === 'google_sheets'
        ? 'Google Sheets'
        : 'Excel / CSV';

    if (rows.length === 0) {
      res.status(400).json({ error: 'Tidak ada baris inventarisasi untuk diimpor.' });
      return;
    }

    let inserted = 0;
    let skipped = 0;
    let flaggedDuplicates = 0;
    const errors: string[] = [];

    const existingRows = queryFacilitiesBase(db) as unknown as FacilityRecord[];

    db.exec('BEGIN;');
    try {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = String(r.name || '').trim();
        const categoryId = Number(r.category_id);
        const districtId = Number(r.district_id);
        const locationName = String(r.location_name || name || '').trim();

        const validation = validateFacilityInput({
          name,
          category_id: categoryId,
          district_id: districtId,
          location_name: locationName,
          unit_count: toNullableNumber(r.unit_count) ?? 1,
          procurement_year: toNullableNumber(r.procurement_year),
          installation_year: toNullableNumber(r.installation_year),
          latitude: toNullableNumber(r.latitude),
          longitude: toNullableNumber(r.longitude),
        });
        if (!validation.valid) {
          skipped += 1;
          errors.push(`Baris ${i + 1}: ${validation.errors[0]}`);
          continue;
        }

        const cat = db.prepare('SELECT id, code, module_key FROM facility_categories WHERE id = ?').get(categoryId) as
          | { id: number; code: string; module_key: string }
          | undefined;
        if (!cat) {
          skipped += 1;
          errors.push(`Baris ${i + 1}: Kategori tidak valid.`);
          continue;
        }

        const roadSegmentId = toNullableNumber(r.road_segment_id);
        const roadVerificationStatus = roadSegmentId ? 'Terverifikasi' : 'Belum Terverifikasi';
        const procYear = toNullableNumber(r.procurement_year);
        const instYear = toNullableNumber(r.installation_year);
        const lat = toNullableNumber(r.latitude);
        const lon = toNullableNumber(r.longitude);
        const cond = normalizeConditionStatus(String(r.condition_status || 'Baik'));
        const op = normalizeOperationalStatus(String(r.operational_status || ''), cond);
        const code = toNullableText(r.inventory_code) || generateInventoryCode(db, cat.code, procYear);

        const dupCheck = detectDuplicateFacility(
          {
            inventory_code: code,
            name,
            category_id: categoryId,
            district_id: districtId,
            road_segment_id: roadSegmentId,
            location_name: locationName,
            latitude: lat,
            longitude: lon,
          },
          existingRows
        );

        if (dupCheck.hasExactCode || (dupCheck.matches.length > 0 && skipDuplicates)) {
          skipped += 1;
          continue;
        }

        const dupNote =
          dupCheck.matches.length > 0
            ? `Impor ${importSource} dengan penanda potensi duplikat (${dupCheck.matches[0].inventory_code})`
            : null;
        if (dupNote) flaggedDuplicates += 1;

        const locRes = db
          .prepare(
            `INSERT INTO locations (district_id, road_segment_id, location_name, sta, latitude, longitude, address_detail)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(districtId, roadSegmentId, locationName, toNullableText(r.sta), lat, lon, toNullableText(r.notes));

        const facRes = db
          .prepare(
            `INSERT INTO facilities (
              inventory_code, name, category_id, subcategory_id, location_id,
              province, district_id, subdistrict, road_segment_id, road_verification_status,
              sta, latitude, longitude, procurement_year, installation_year,
              unit_count, unit_label, brand_model, technical_specs,
              condition_status, operational_status, last_inspection_date, surveyor_name, duplicate_flag_note,
              asset_owner_id, managing_institution_id, maintenance_institution_id,
              bptd_authority_status, budget_source, asset_control_status,
              inventory_status, verification_status, notes, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 'Kewenangan Penuh BPTD', 'APBN', 'Aset Milik BPTD', 'Terdata', 'Belum Diverifikasi', ?, ?)`
          )
          .run(
            code,
            name,
            categoryId,
            toNullableNumber(r.subcategory_id),
            Number(locRes.lastInsertRowid),
            toNullableText(r.province) || 'Sulawesi Selatan',
            districtId,
            toNullableText(r.subdistrict),
            roadSegmentId,
            roadVerificationStatus,
            toNullableText(r.sta),
            lat,
            lon,
            procYear,
            instYear,
            Math.max(1, Math.round(Number(r.unit_count || 1))),
            toNullableText(r.unit_label) || 'Unit',
            toNullableText(r.brand_model),
            toNullableText(r.technical_specs),
            cond,
            op,
            toNullableText(r.last_inspection_date),
            toNullableText(r.surveyor_name) || req.user!.full_name,
            dupNote,
            toNullableText(r.notes),
            req.user!.id
          );

        const newId = Number(facRes.lastInsertRowid);
        if (cat.module_key === 'apill') {
          const apillSys = normalizeApillSystemType(toNullableText(r.apill_system)) || 'OTONOM';
          db.prepare(
            `INSERT INTO traffic_lights (
              facility_id, intersection_name, intersection_type, controller_type,
              phase_count, cycle_time_sec, phase_durations_json, timing_mode,
              installation_year, physical_condition, operational_status
            ) VALUES (?, ?, 'Bersinyal', ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            newId,
            locationName,
            apillSys,
            toNullableNumber(r.apill_phase_count),
            toNullableNumber(r.apill_cycle_time_sec),
            toNullableText(r.apill_phase_durations_json),
            toNullableText(r.apill_timing_mode),
            instYear || procYear,
            cond,
            op
          );
        }

        db.prepare(
          `INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by, changed_by_name)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          newId,
          `Impor ${importSource}`,
          `Impor data inventarisasi ${code} dari ${importSource} (${cond} / ${op})`,
          JSON.stringify({ inventory_code: code, name, road_verification_status: roadVerificationStatus }),
          req.user!.id,
          req.user!.full_name
        );

        existingRows.push({
          id: newId,
          inventory_code: code,
          name,
          category_id: categoryId,
          category_code: cat.code,
          category_name: '',
          module_key: cat.module_key,
          location_id: Number(locRes.lastInsertRowid),
          location_name: locationName,
          district_id: districtId,
          district_name: '',
          road_segment_id: roadSegmentId,
          segment_number: null,
          segment_name: null,
          sta: toNullableText(r.sta),
          latitude: lat,
          longitude: lon,
          procurement_year: procYear,
          unit_count: Number(r.unit_count || 1),
          unit_label: toNullableText(r.unit_label) || 'Unit',
          condition_status: cond,
          operational_status: op,
          asset_owner_id: 1,
          managing_institution_id: 1,
          maintenance_institution_id: 1,
          bptd_authority_status: 'Kewenangan Penuh BPTD',
          budget_source: 'APBN',
          asset_control_status: 'Aset Milik BPTD',
          inventory_status: 'Terdata',
          verification_status: 'Belum Diverifikasi',
          notes: toNullableText(r.notes),
          created_at: '',
          updated_at: '',
        });

        inserted += 1;
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ error: `Gagal mengimpor data: ${(err as Error).message}` });
      return;
    }

    writeAuditLog({
      user: req.user,
      activity_type: `Impor Inventarisasi ${importSource}`,
      entity_type: 'facilities',
      entity_id: 'batch',
      summary: `Impor ${importSource} inventarisasi: ${inserted} ditambah, ${skipped} dilewati, ${flaggedDuplicates} ditandai potensi duplikat`,
      ip_address: req.ip,
    });

    res.status(201).json({ inserted, skipped, flagged_duplicates: flaggedDuplicates, errors });
  }
);

facilitiesRouter.patch(
  '/facilities/:id',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM facilities WHERE id = ?').get(id) as
      | Record<string, string | number | null>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Fasilitas tidak ditemukan.' });
      return;
    }

    const canVerify = req.user!.role === 'super_admin' || req.user!.role === 'admin';
    const nextVerification =
      canVerify && req.body?.verification_status
        ? String(req.body.verification_status)
        : String(existing.verification_status);

    const nextCategoryId = Number(req.body?.category_id || existing.category_id);
    const nextSubcategoryId =
      req.body?.subcategory_id !== undefined
        ? toNullableNumber(req.body.subcategory_id)
        : (existing.subcategory_id as number | null);
    const nextDistrictId = Number(req.body?.district_id || existing.district_id);
    const nextRoadSegmentId =
      req.body?.road_segment_id !== undefined
        ? toNullableNumber(req.body.road_segment_id)
        : (existing.road_segment_id as number | null);

    const nextRoadVerificationStatus = nextRoadSegmentId ? 'Terverifikasi' : 'Belum Terverifikasi';

    const nextCatCheck = db
      .prepare('SELECT id, code, module_key FROM facility_categories WHERE id = ?')
      .get(nextCategoryId) as { id: number; code: string; module_key: string } | undefined;
    if (nextCatCheck?.code === 'CCTV' && req.body?.cctv_camera?.apill_facility_id !== undefined) {
      const apillId = toNullableNumber(req.body.cctv_camera.apill_facility_id);
      if (!apillId) {
        res.status(400).json({
          error: 'Persimpangan APILL yang sudah bersistem ATCS atau SEMI ATCS wajib dipilih untuk unit CCTV.',
        });
        return;
      }
      const linkedApill = db
        .prepare(
          `SELECT f.id, fc.code AS category_code, tl.controller_type
           FROM facilities f
           INNER JOIN facility_categories fc ON fc.id = f.category_id
           LEFT JOIN traffic_lights tl ON tl.facility_id = f.id
           WHERE f.id = ?`
        )
        .get(apillId) as { id: number; category_code: string; controller_type: string | null } | undefined;
      const ctrl = String(linkedApill?.controller_type || '').trim().toUpperCase();
      if (!linkedApill || linkedApill.category_code !== 'APILL' || (ctrl !== 'ATCS' && ctrl !== 'SEMI ATCS')) {
        res.status(400).json({
          error: 'CCTV hanya dapat dihubungkan ke persimpangan APILL yang bersistem ATCS atau SEMI ATCS.',
        });
        return;
      }
    }
    const nextCondition = req.body?.condition_status
      ? normalizeConditionStatus(String(req.body.condition_status), 'Baik')
      : normalizeConditionStatus(String(existing.condition_status), 'Baik');
    const nextOperational = req.body?.operational_status
      ? normalizeOperationalStatus(String(req.body.operational_status), nextCondition)
      : normalizeOperationalStatus(String(existing.operational_status || ''), nextCondition);

    const nextLat = req.body?.latitude !== undefined ? toNullableNumber(req.body.latitude) : (existing.latitude as number | null);
    const nextLon = req.body?.longitude !== undefined ? toNullableNumber(req.body.longitude) : (existing.longitude as number | null);
    const nextSta = req.body?.sta !== undefined ? toNullableText(req.body.sta) : (existing.sta as string | null);

    if ((nextLat !== null && (nextLat < -11 || nextLat > 6)) || (nextLon !== null && (nextLon < 95 || nextLon > 141))) {
      res.status(400).json({ error: 'Koordinat lintang/bujur di luar cakupan wilayah Indonesia.' });
      return;
    }

    if (req.body?.location_name !== undefined || req.body?.district_id !== undefined || req.body?.road_segment_id !== undefined) {
      db.prepare(
        `UPDATE locations SET
          district_id = ?, road_segment_id = ?,
          location_name = COALESCE(?, location_name),
          sta = ?, latitude = ?, longitude = ?
         WHERE id = ?`
      ).run(
        nextDistrictId,
        nextRoadSegmentId,
        toNullableText(req.body?.location_name),
        nextSta,
        nextLat,
        nextLon,
        Number(existing.location_id)
      );
    }

    db.prepare(
      `UPDATE facilities SET
        name = ?, category_id = ?, subcategory_id = ?, province = ?, district_id = ?, subdistrict = ?,
        road_segment_id = ?, road_verification_status = ?, sta = ?, latitude = ?, longitude = ?,
        procurement_year = ?, installation_year = ?, unit_count = ?, unit_label = ?,
        brand_model = ?, technical_specs = ?,
        condition_status = ?, operational_status = ?, last_inspection_date = ?, surveyor_name = ?,
        asset_owner_id = ?, managing_institution_id = ?, maintenance_institution_id = ?,
        bptd_authority_status = ?, budget_source = ?, asset_control_status = ?,
        inventory_status = ?, verification_status = ?, notes = ?,
        verified_by = CASE WHEN ? = 'Terverifikasi' THEN ? ELSE verified_by END,
        verified_at = CASE WHEN ? = 'Terverifikasi' THEN datetime('now') ELSE verified_at END,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      toNullableText(req.body?.name) || existing.name,
      nextCategoryId,
      nextSubcategoryId,
      toNullableText(req.body?.province) || existing.province || 'Sulawesi Selatan',
      nextDistrictId,
      req.body?.subdistrict !== undefined ? toNullableText(req.body.subdistrict) : existing.subdistrict,
      nextRoadSegmentId,
      nextRoadVerificationStatus,
      nextSta,
      nextLat,
      nextLon,
      req.body?.procurement_year !== undefined ? toNullableNumber(req.body.procurement_year) : existing.procurement_year,
      req.body?.installation_year !== undefined ? toNullableNumber(req.body.installation_year) : existing.installation_year,
      Math.max(1, Number(req.body?.unit_count || existing.unit_count)),
      toNullableText(req.body?.unit_label) || existing.unit_label || 'Unit',
      req.body?.brand_model !== undefined ? toNullableText(req.body.brand_model) : existing.brand_model,
      req.body?.technical_specs !== undefined ? toNullableText(req.body.technical_specs) : existing.technical_specs,
      nextCondition,
      nextOperational,
      req.body?.last_inspection_date !== undefined ? toNullableText(req.body.last_inspection_date) : existing.last_inspection_date,
      req.body?.surveyor_name !== undefined ? toNullableText(req.body.surveyor_name) : existing.surveyor_name,
      Number(req.body?.asset_owner_id || existing.asset_owner_id),
      Number(req.body?.managing_institution_id || existing.managing_institution_id),
      Number(req.body?.maintenance_institution_id || existing.maintenance_institution_id),
      req.body?.bptd_authority_status ? String(req.body.bptd_authority_status) : existing.bptd_authority_status,
      req.body?.budget_source !== undefined ? toNullableText(req.body.budget_source) : existing.budget_source,
      req.body?.asset_control_status ? String(req.body.asset_control_status) : existing.asset_control_status,
      req.body?.inventory_status ? String(req.body.inventory_status) : existing.inventory_status,
      nextVerification,
      req.body?.notes !== undefined ? toNullableText(req.body.notes) : existing.notes,
      nextVerification,
      req.user!.id,
      nextVerification,
      id
    );

    const nextCat = db
      .prepare('SELECT id, code, module_key FROM facility_categories WHERE id = ?')
      .get(nextCategoryId) as { id: number; code: string; module_key: string } | undefined;
    if (nextCat) {
      upsertSubmoduleRecords(
        db,
        id,
        nextCat,
        String(toNullableText(req.body?.name) || existing.name),
        String(toNullableText(req.body?.location_name) || existing.location_name || ''),
        nextCondition,
        nextOperational,
        req.body || {}
      );
    }

    const eventType =
      nextVerification !== existing.verification_status ? 'Verifikasi Data' : 'Pembaruan Data';
    db.prepare(
      `INSERT INTO facility_history (facility_id, event_type, summary, previous_data_json, new_data_json, changed_by, changed_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      eventType,
      `${eventType}: Kondisi ${nextCondition}, Operasional ${nextOperational}, Verifikasi ${nextVerification}`,
      JSON.stringify({
        condition_status: existing.condition_status,
        operational_status: existing.operational_status,
        verification_status: existing.verification_status,
        road_segment_id: existing.road_segment_id,
      }),
      JSON.stringify({
        condition_status: nextCondition,
        operational_status: nextOperational,
        verification_status: nextVerification,
        road_segment_id: nextRoadSegmentId,
      }),
      req.user!.id,
      req.user!.full_name
    );

    writeAuditLog({
      user: req.user,
      activity_type: 'Perbarui Fasilitas',
      entity_type: 'facilities',
      entity_id: id,
      summary: `Memperbarui fasilitas ${existing.inventory_code}`,
      ip_address: req.ip,
    });

    res.json({ ok: true });
  }
);

facilitiesRouter.delete(
  '/facilities/:id',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT inventory_code, name FROM facilities WHERE id = ?').get(id) as
      | { inventory_code: string; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Fasilitas tidak ditemukan.' });
      return;
    }

    db.prepare('DELETE FROM facilities WHERE id = ?').run(id);
    writeAuditLog({
      user: req.user,
      activity_type: 'Hapus Fasilitas',
      entity_type: 'facilities',
      entity_id: id,
      summary: `Menghapus fasilitas ${existing.inventory_code} (${existing.name})`,
      ip_address: req.ip,
    });
    res.json({ ok: true });
  }
);

// Sub-item ZoSS
facilitiesRouter.post(
  '/zoss/:zossLocationId/items',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const zossLocationId = Number(req.params.zossLocationId);
    const itemType = String(req.body?.item_type || '').trim();
    if (!itemType) {
      res.status(400).json({ error: 'Jenis fasilitas ZoSS wajib diisi.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO zoss_facility_items (zoss_location_id, item_type, quantity, unit, condition_status, notes)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        zossLocationId,
        itemType,
        toNullableNumber(req.body?.quantity),
        toNullableText(req.body?.unit) || 'Unit',
        req.body?.condition_status || 'Baik',
        toNullableText(req.body?.notes)
      );
    writeAuditLog({
      user: req.user,
      activity_type: 'Tambah Item ZoSS',
      entity_type: 'zoss_facility_items',
      entity_id: Number(info.lastInsertRowid),
      summary: `Menambah komponen ZoSS '${itemType}'`,
      ip_address: req.ip,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  }
);

facilitiesRouter.post(
  '/facilities/import-gis-points',
  requireAuth(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const points = Array.isArray(req.body?.points) ? req.body.points : [];
    const fileName = String(req.body?.file_name || 'titik_fasilitas.geojson').trim();

    if (points.length === 0) {
      res.status(400).json({ error: 'Tidak ada titik koordinat GIS untuk diterapkan.' });
      return;
    }

    const allFacilities = db
      .prepare('SELECT id, inventory_code, name, location_id, latitude, longitude FROM facilities')
      .all() as Array<{
      id: number;
      inventory_code: string;
      name: string;
      location_id: number;
      latitude: number | null;
      longitude: number | null;
    }>;

    const byCode = new Map<string, typeof allFacilities[number]>();
    const byName = new Map<string, typeof allFacilities[number]>();
    for (const f of allFacilities) {
      byCode.set(f.inventory_code.trim().toUpperCase(), f);
      byName.set(f.name.trim().toUpperCase(), f);
    }

    const updateFacStmt = db.prepare(
      "UPDATE facilities SET latitude = ?, longitude = ?, updated_at = datetime('now') WHERE id = ?"
    );
    const updateLocStmt = db.prepare('UPDATE locations SET latitude = ?, longitude = ? WHERE id = ?');
    const histStmt = db.prepare(
      `INSERT INTO facility_history (facility_id, event_type, summary, previous_data_json, new_data_json, changed_by, changed_by_name)
       VALUES (?, 'Impor Koordinat GIS', ?, ?, ?, ?, ?)`
    );

    let updated = 0;
    let unmatched = 0;
    const unmatchedNames: string[] = [];

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const pt of points) {
        const invCode = pt?.inventory_code ? String(pt.inventory_code).trim().toUpperCase() : '';
        const ptName = pt?.name ? String(pt.name).trim().toUpperCase() : '';
        const lat = Number(pt?.latitude);
        const lon = Number(pt?.longitude);

        if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -11 || lat > 6 || lon < 95 || lon > 141) {
          unmatched += 1;
          continue;
        }

        const target =
          (invCode ? byCode.get(invCode) : undefined) ||
          (ptName ? byName.get(ptName) : undefined);

        if (!target) {
          unmatched += 1;
          unmatchedNames.push(invCode || ptName || 'Titik tanpa kode');
          continue;
        }

        updateFacStmt.run(lat, lon, target.id);
        updateLocStmt.run(lat, lon, target.location_id);
        histStmt.run(
          target.id,
          `Pembaruan koordinat GPS via GIS (${fileName})`,
          JSON.stringify({ latitude: target.latitude, longitude: target.longitude }),
          JSON.stringify({ latitude: lat, longitude: lon }),
          req.user!.id,
          req.user!.full_name
        );
        updated += 1;
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    writeAuditLog({
      user: req.user,
      activity_type: 'Impor Koordinat GIS Fasilitas',
      entity_type: 'facilities',
      summary: `Impor GIS '${fileName}': ${updated} koordinat fasilitas diperbarui, ${unmatched} tidak cocok`,
      ip_address: req.ip,
    });

    res.json({ updated, unmatched, unmatchedNames: unmatchedNames.slice(0, 15) });
  }
);
