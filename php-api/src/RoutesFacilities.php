<?php
declare(strict_types=1);

function generateInventoryCodePhp(PDO $pdo, string $catCode, ?int $yearHint): string
{
    $year = $yearHint ?: (int)date('Y');
    $prefix = "SIFASKES-{$catCode}-{$year}-";
    $stmt = $pdo->prepare('SELECT inventory_code FROM facilities WHERE inventory_code LIKE ?');
    $stmt->execute([$prefix . '%']);
    $maxSeq = 0;
    foreach ($stmt->fetchAll() as $row) {
        $tail = substr((string)$row['inventory_code'], strlen($prefix));
        if (ctype_digit($tail)) {
            $num = (int)$tail;
            if ($num > $maxSeq) {
                $maxSeq = $num;
            }
        }
    }
    return $prefix . str_pad((string)($maxSeq + 1), 4, '0', STR_PAD_LEFT);
}

function queryFacilitiesBasePhp(PDO $pdo): array
{
    return dbPrepareAll(
        $pdo,
        'SELECT f.*, fc.code AS category_code, fc.name AS category_name, fc.module_key,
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
         ORDER BY f.updated_at DESC, f.id DESC'
    );
}

function detectDuplicateFacilityPhp(array $candidate, array $existingRows, ?int $ignoreId = null): array
{
    $hasExactCode = false;
    $matches = [];
    $candCode = strtolower(trim((string)($candidate['inventory_code'] ?? '')));
    $candName = strtolower(trim((string)($candidate['name'] ?? '')));
    $candLoc = strtolower(trim((string)($candidate['location_name'] ?? '')));
    $candCat = (int)($candidate['category_id'] ?? 0);
    $candDist = (int)($candidate['district_id'] ?? 0);
    $candLat = isset($candidate['latitude']) && is_numeric($candidate['latitude']) ? (float)$candidate['latitude'] : null;
    $candLon = isset($candidate['longitude']) && is_numeric($candidate['longitude']) ? (float)$candidate['longitude'] : null;

    foreach ($existingRows as $row) {
        $rowId = (int)$row['id'];
        if ($ignoreId !== null && $rowId === $ignoreId) {
            continue;
        }
        if ($candCode !== '' && strtolower((string)$row['inventory_code']) === $candCode) {
            $hasExactCode = true;
            $matches[] = [
                'id' => $rowId,
                'inventory_code' => $row['inventory_code'],
                'name' => $row['name'],
                'reason' => 'Kode inventarisasi identik',
            ];
            continue;
        }
        if ((int)$row['category_id'] !== $candCat || (int)$row['district_id'] !== $candDist) {
            continue;
        }
        $sameName = $candName !== '' && strtolower(trim((string)$row['name'])) === $candName;
        $sameLoc = $candLoc !== '' && strtolower(trim((string)$row['location_name'])) === $candLoc;
        if ($sameName && $sameLoc) {
            $matches[] = [
                'id' => $rowId,
                'inventory_code' => $row['inventory_code'],
                'name' => $row['name'],
                'reason' => 'Nama fasilitas, kategori, dan lokasi identik di kabupaten/kota yang sama',
            ];
            continue;
        }
        if ($candLat !== null && $candLon !== null && $row['latitude'] !== null && $row['longitude'] !== null) {
            $distKm = haversineDistanceKm($candLat, $candLon, (float)$row['latitude'], (float)$row['longitude']);
            if ($distKm <= 0.05 && ($sameName || $sameLoc)) {
                $matches[] = [
                    'id' => $rowId,
                    'inventory_code' => $row['inventory_code'],
                    'name' => $row['name'],
                    'reason' => 'Koordinat berdekatan (< 50 m) dengan kategori dan nama/lokasi serupa',
                ];
            }
        }
    }

    return ['hasExactCode' => $hasExactCode, 'matches' => $matches];
}

function insertSubmoduleRecordsPhp(
    PDO $pdo,
    int $facilityId,
    array $cat,
    string $name,
    string $locationName,
    string $conditionStatus,
    string $operationalStatus,
    array $body
): void {
    $moduleKey = (string)$cat['module_key'];
    $catCode = (string)$cat['code'];

    if ($moduleKey === 'apill') {
        $tl = is_array($body['traffic_light'] ?? null) ? $body['traffic_light'] : [];
        $pdo->prepare(
            'INSERT INTO traffic_lights (
                facility_id, intersection_name, intersection_legs, pole_count, lamp_count,
                controller_type, controller_brand_model,
                phase_count, cycle_time_sec, phase_durations_json, timing_mode,
                installation_year, physical_condition, electrical_condition, network_condition, operational_status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $facilityId,
            toNullableText($tl['intersection_name'] ?? null) ?: $locationName,
            toNullableNumber($tl['intersection_legs'] ?? null),
            toNullableNumber($tl['pole_count'] ?? null),
            toNullableNumber($tl['lamp_count'] ?? null),
            toNullableText($tl['controller_type'] ?? null),
            toNullableText($tl['controller_brand_model'] ?? null),
            toNullableNumber($tl['phase_count'] ?? null),
            toNullableNumber($tl['cycle_time_sec'] ?? null),
            toNullableText($tl['phase_durations_json'] ?? null),
            toNullableText($tl['timing_mode'] ?? null),
            toNullableNumber($tl['installation_year'] ?? ($body['installation_year'] ?? null)),
            toNullableText($tl['physical_condition'] ?? null) ?: $conditionStatus,
            toNullableText($tl['electrical_condition'] ?? null),
            toNullableText($tl['network_condition'] ?? null),
            (string)($tl['operational_status'] ?? 'Belum Diperiksa'),
        ]);
    } elseif ($moduleKey === 'atcs_cctv') {
        $atcs = is_array($body['atcs_location'] ?? null) ? $body['atcs_location'] : [];
        $pdo->prepare('INSERT INTO atcs_locations (facility_id, location_name, intersection_legs) VALUES (?, ?, ?)')
            ->execute([
                $facilityId,
                toNullableText($atcs['location_name'] ?? null) ?: $locationName,
                toNullableNumber($atcs['intersection_legs'] ?? null),
            ]);
        $atcsLocId = (int)$pdo->lastInsertId();

        if ($catCode === 'CCTV' || !empty($body['cctv_camera'])) {
            $cam = is_array($body['cctv_camera'] ?? null) ? $body['cctv_camera'] : [];
            $pdo->prepare(
                'INSERT INTO cctv_cameras (
                    facility_id, atcs_location_id, camera_name, ip_address, nvr_name,
                    channel_number, rtsp_endpoint, connection_status, camera_condition, outage_history
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $facilityId,
                $atcsLocId,
                toNullableText($cam['camera_name'] ?? null) ?: $name,
                toNullableText($cam['ip_address'] ?? null),
                toNullableText($cam['nvr_name'] ?? null),
                toNullableText($cam['channel_number'] ?? null),
                toNullableText($cam['rtsp_endpoint'] ?? null),
                (string)($cam['connection_status'] ?? 'Belum Terhubung / Offline'),
                (string)($cam['camera_condition'] ?? 'Belum diperiksa'),
                toNullableText($cam['outage_history'] ?? null),
            ]);
        }
    } elseif ($moduleKey === 'zoss') {
        $zoss = is_array($body['zoss_location'] ?? null) ? $body['zoss_location'] : [];
        $pdo->prepare(
            'INSERT INTO zoss_locations (facility_id, school_name, road_name, construction_year) VALUES (?, ?, ?, ?)'
        )->execute([
            $facilityId,
            toNullableText($zoss['school_name'] ?? null) ?: $name,
            toNullableText($zoss['road_name'] ?? null) ?: $locationName,
            toNullableNumber($zoss['construction_year'] ?? ($body['installation_year'] ?? null)),
        ]);
    } elseif ($moduleKey === 'pju_conventional') {
        $cp = is_array($body['conventional_pju'] ?? null) ? $body['conventional_pju'] : [];
        $pjuCode = toNullableText($cp['pju_code'] ?? null) ?: 'PJUK-' . str_pad((string)$facilityId, 4, '0', STR_PAD_LEFT);
        $pdo->prepare(
            'INSERT INTO conventional_pju (
                facility_id, pju_code, installation_year, pole_count, lit_road_length_m,
                pole_spacing_m, pole_height_m, pole_type, pole_condition,
                operational_status, power_source_condition, operating_hours_info,
                electricity_cost_info, last_inspection_date
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $facilityId,
            $pjuCode,
            toNullableNumber($cp['installation_year'] ?? ($body['installation_year'] ?? null)),
            toNullableNumber($cp['pole_count'] ?? null),
            toNullableNumber($cp['lit_road_length_m'] ?? null),
            toNullableNumber($cp['pole_spacing_m'] ?? null),
            toNullableNumber($cp['pole_height_m'] ?? null),
            toNullableText($cp['pole_type'] ?? null),
            toNullableText($cp['pole_condition'] ?? null),
            (string)($cp['operational_status'] ?? 'Belum Diperiksa'),
            toNullableText($cp['power_source_condition'] ?? null),
            toNullableText($cp['operating_hours_info'] ?? null),
            toNullableText($cp['electricity_cost_info'] ?? null),
            toNullableText($cp['last_inspection_date'] ?? ($body['last_inspection_date'] ?? null)),
        ]);
        $cpjuId = (int)$pdo->lastInsertId();

        $pnl = is_array($body['conventional_pju_panel'] ?? null) ? $body['conventional_pju_panel'] : [];
        $pdo->prepare(
            'INSERT INTO conventional_pju_panels (
                conventional_pju_id, pln_customer_id, installed_power_va, nominal_voltage,
                phase_system, distribution_panel, mcb_type_capacity, cable_type_size,
                grounding_system, protection_system, control_system, panel_condition
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $cpjuId,
            toNullableText($pnl['pln_customer_id'] ?? null),
            toNullableNumber($pnl['installed_power_va'] ?? null),
            toNullableText($pnl['nominal_voltage'] ?? null),
            toNullableText($pnl['phase_system'] ?? null),
            toNullableText($pnl['distribution_panel'] ?? null),
            toNullableText($pnl['mcb_type_capacity'] ?? null),
            toNullableText($pnl['cable_type_size'] ?? null),
            toNullableText($pnl['grounding_system'] ?? null),
            toNullableText($pnl['protection_system'] ?? null),
            toNullableText($pnl['control_system'] ?? null),
            toNullableText($pnl['panel_condition'] ?? null),
        ]);

        $lmp = is_array($body['conventional_pju_lamp'] ?? null) ? $body['conventional_pju_lamp'] : [];
        $pdo->prepare(
            'INSERT INTO conventional_pju_lamps (
                conventional_pju_id, lamp_type, brand_type, lamp_power_watt, lamps_per_pole,
                armature_condition, driver_ballast_condition, reflector_cover_condition, lighting_status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $cpjuId,
            toNullableText($lmp['lamp_type'] ?? null),
            toNullableText($lmp['brand_type'] ?? null),
            toNullableNumber($lmp['lamp_power_watt'] ?? null),
            toNullableNumber($lmp['lamps_per_pole'] ?? null),
            toNullableText($lmp['armature_condition'] ?? null),
            toNullableText($lmp['driver_ballast_condition'] ?? null),
            toNullableText($lmp['reflector_cover_condition'] ?? null),
            (string)($lmp['lighting_status'] ?? 'Belum Diperiksa'),
        ]);
    } elseif ($moduleKey === 'pju_solar') {
        $sp = is_array($body['solar_pju'] ?? null) ? $body['solar_pju'] : [];
        $pjuCode = toNullableText($sp['pju_code'] ?? null) ?: 'PJUTS-' . str_pad((string)$facilityId, 4, '0', STR_PAD_LEFT);
        $pdo->prepare(
            'INSERT INTO solar_pju (
                facility_id, pju_code, installation_year, unit_count, pole_spacing_m,
                pole_height_m, pole_type, pole_condition, operational_status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $facilityId,
            $pjuCode,
            toNullableNumber($sp['installation_year'] ?? ($body['installation_year'] ?? null)),
            toNullableNumber($sp['unit_count'] ?? ($body['unit_count'] ?? null)),
            toNullableNumber($sp['pole_spacing_m'] ?? null),
            toNullableNumber($sp['pole_height_m'] ?? null),
            toNullableText($sp['pole_type'] ?? null),
            toNullableText($sp['pole_condition'] ?? null),
            (string)($sp['operational_status'] ?? 'Belum Diperiksa'),
        ]);
        $spjuId = (int)$pdo->lastInsertId();

        $pnl = is_array($body['solar_pju_panel'] ?? null) ? $body['solar_pju_panel'] : [];
        $pdo->prepare(
            'INSERT INTO solar_pju_panels (
                solar_pju_id, panel_type, brand_model, capacity_wp, panel_count,
                voltage_current_info, orientation_direction, tilt_angle_deg,
                surface_condition, cable_connector_condition, mounting_condition
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $spjuId,
            toNullableText($pnl['panel_type'] ?? null),
            toNullableText($pnl['brand_model'] ?? null),
            toNullableNumber($pnl['capacity_wp'] ?? null),
            toNullableNumber($pnl['panel_count'] ?? null),
            toNullableText($pnl['voltage_current_info'] ?? null),
            toNullableText($pnl['orientation_direction'] ?? null),
            toNullableNumber($pnl['tilt_angle_deg'] ?? null),
            toNullableText($pnl['surface_condition'] ?? null),
            toNullableText($pnl['cable_connector_condition'] ?? null),
            toNullableText($pnl['mounting_condition'] ?? null),
        ]);

        $bat = is_array($body['solar_pju_battery'] ?? null) ? $body['solar_pju_battery'] : [];
        $pdo->prepare(
            'INSERT INTO solar_pju_batteries (
                solar_pju_id, battery_type, brand_model, voltage_v, capacity_ah, capacity_wh,
                installation_year, battery_condition, charging_status, terminal_condition, replacement_history
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $spjuId,
            toNullableText($bat['battery_type'] ?? null),
            toNullableText($bat['brand_model'] ?? null),
            toNullableNumber($bat['voltage_v'] ?? null),
            toNullableNumber($bat['capacity_ah'] ?? null),
            toNullableNumber($bat['capacity_wh'] ?? null),
            toNullableNumber($bat['installation_year'] ?? null),
            toNullableText($bat['battery_condition'] ?? null),
            toNullableText($bat['charging_status'] ?? null),
            toNullableText($bat['terminal_condition'] ?? null),
            toNullableText($bat['replacement_history'] ?? null),
        ]);

        $ctrl = is_array($body['solar_pju_controller'] ?? null) ? $body['solar_pju_controller'] : [];
        $pdo->prepare(
            'INSERT INTO solar_pju_controllers (
                solar_pju_id, controller_type, brand_model, system_voltage_v, current_capacity_a,
                charging_status, controller_condition, fault_history
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $spjuId,
            toNullableText($ctrl['controller_type'] ?? null),
            toNullableText($ctrl['brand_model'] ?? null),
            toNullableNumber($ctrl['system_voltage_v'] ?? null),
            toNullableNumber($ctrl['current_capacity_a'] ?? null),
            toNullableText($ctrl['charging_status'] ?? null),
            toNullableText($ctrl['controller_condition'] ?? null),
            toNullableText($ctrl['fault_history'] ?? null),
        ]);

        $lmp = is_array($body['solar_pju_lamp'] ?? null) ? $body['solar_pju_lamp'] : [];
        $pdo->prepare(
            'INSERT INTO solar_pju_lamps (
                solar_pju_id, led_type, brand_model, lamp_power_watt, lamp_count,
                on_schedule, nightly_duration_hours, auto_control_system, light_sensor,
                motion_sensor, battery_autonomy_hours, lighting_status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $spjuId,
            toNullableText($lmp['led_type'] ?? null),
            toNullableText($lmp['brand_model'] ?? null),
            toNullableNumber($lmp['lamp_power_watt'] ?? null),
            toNullableNumber($lmp['lamp_count'] ?? null),
            toNullableText($lmp['on_schedule'] ?? null),
            toNullableNumber($lmp['nightly_duration_hours'] ?? null),
            toNullableText($lmp['auto_control_system'] ?? null),
            toNullableText($lmp['light_sensor'] ?? null),
            toNullableText($lmp['motion_sensor'] ?? null),
            toNullableNumber($lmp['battery_autonomy_hours'] ?? null),
            (string)($lmp['lighting_status'] ?? 'Belum Diperiksa'),
        ]);
    }
}

function upsertSubmoduleRecordsPhp(
    PDO $pdo,
    int $facilityId,
    array $cat,
    string $name,
    string $locationName,
    string $conditionStatus,
    string $operationalStatus,
    array $body
): void {
    $keys = [
        'traffic_light', 'atcs_location', 'cctv_camera', 'zoss_location',
        'conventional_pju', 'conventional_pju_panel', 'conventional_pju_lamp',
        'solar_pju', 'solar_pju_panel', 'solar_pju_battery', 'solar_pju_controller', 'solar_pju_lamp',
    ];
    $hasAny = false;
    foreach ($keys as $k) {
        if (!empty($body[$k])) {
            $hasAny = true;
            break;
        }
    }
    if (!$hasAny) {
        return;
    }

    $moduleKey = (string)$cat['module_key'];

    if ($moduleKey === 'apill' && !empty($body['traffic_light'])) {
        $tl = $body['traffic_light'];
        $stmt = $pdo->prepare('SELECT id FROM traffic_lights WHERE facility_id = ?');
        $stmt->execute([$facilityId]);
        if (!$stmt->fetch()) {
            insertSubmoduleRecordsPhp($pdo, $facilityId, $cat, $name, $locationName, $conditionStatus, $operationalStatus, $body);
            return;
        }
        $pdo->prepare(
            'UPDATE traffic_lights SET
                intersection_name = COALESCE(?, intersection_name),
                intersection_legs = ?, pole_count = ?, lamp_count = ?,
                controller_type = ?, controller_brand_model = ?,
                phase_count = ?, cycle_time_sec = ?, phase_durations_json = ?, timing_mode = ?,
                physical_condition = ?, operational_status = ?
             WHERE facility_id = ?'
        )->execute([
            toNullableText($tl['intersection_name'] ?? null) ?: $locationName,
            toNullableNumber($tl['intersection_legs'] ?? null),
            toNullableNumber($tl['pole_count'] ?? null),
            toNullableNumber($tl['lamp_count'] ?? null),
            toNullableText($tl['controller_type'] ?? null),
            toNullableText($tl['controller_brand_model'] ?? null),
            toNullableNumber($tl['phase_count'] ?? null),
            toNullableNumber($tl['cycle_time_sec'] ?? null),
            toNullableText($tl['phase_durations_json'] ?? null),
            toNullableText($tl['timing_mode'] ?? null),
            toNullableText($tl['physical_condition'] ?? null) ?: $conditionStatus,
            (string)($tl['operational_status'] ?? 'Belum Diperiksa'),
            $facilityId,
        ]);
    } elseif ($moduleKey === 'atcs_cctv') {
        $stmt = $pdo->prepare('SELECT id FROM atcs_locations WHERE facility_id = ?');
        $stmt->execute([$facilityId]);
        $atcsLoc = $stmt->fetch();
        if (!$atcsLoc) {
            $atcs = is_array($body['atcs_location'] ?? null) ? $body['atcs_location'] : [];
            $pdo->prepare('INSERT INTO atcs_locations (facility_id, location_name, intersection_legs) VALUES (?, ?, ?)')
                ->execute([
                    $facilityId,
                    toNullableText($atcs['location_name'] ?? null) ?: $locationName,
                    toNullableNumber($atcs['intersection_legs'] ?? null),
                ]);
            $atcsLocId = (int)$pdo->lastInsertId();
        } else {
            $atcsLocId = (int)$atcsLoc['id'];
            if (!empty($body['atcs_location'])) {
                $atcs = $body['atcs_location'];
                $pdo->prepare('UPDATE atcs_locations SET location_name = COALESCE(?, location_name), intersection_legs = ? WHERE id = ?')
                    ->execute([
                        toNullableText($atcs['location_name'] ?? null) ?: $locationName,
                        toNullableNumber($atcs['intersection_legs'] ?? null),
                        $atcsLocId,
                    ]);
            }
        }
        if (!empty($body['cctv_camera'])) {
            $cam = $body['cctv_camera'];
            $camStmt = $pdo->prepare('SELECT id FROM cctv_cameras WHERE facility_id = ? ORDER BY id ASC LIMIT 1');
            $camStmt->execute([$facilityId]);
            $existingCam = $camStmt->fetch();
            if ($existingCam) {
                $pdo->prepare(
                    'UPDATE cctv_cameras SET
                        camera_name = COALESCE(?, camera_name), ip_address = ?, nvr_name = ?,
                        channel_number = ?, rtsp_endpoint = ?, connection_status = ?, camera_condition = ?
                     WHERE id = ?'
                )->execute([
                    toNullableText($cam['camera_name'] ?? null) ?: $name,
                    toNullableText($cam['ip_address'] ?? null),
                    toNullableText($cam['nvr_name'] ?? null),
                    toNullableText($cam['channel_number'] ?? null),
                    toNullableText($cam['rtsp_endpoint'] ?? null),
                    (string)($cam['connection_status'] ?? 'Belum Terhubung / Offline'),
                    (string)($cam['camera_condition'] ?? 'Belum diperiksa'),
                    (int)$existingCam['id'],
                ]);
            } else {
                $pdo->prepare(
                    'INSERT INTO cctv_cameras (
                        facility_id, atcs_location_id, camera_name, ip_address, nvr_name,
                        channel_number, rtsp_endpoint, connection_status, camera_condition
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $facilityId,
                    $atcsLocId,
                    toNullableText($cam['camera_name'] ?? null) ?: $name,
                    toNullableText($cam['ip_address'] ?? null),
                    toNullableText($cam['nvr_name'] ?? null),
                    toNullableText($cam['channel_number'] ?? null),
                    toNullableText($cam['rtsp_endpoint'] ?? null),
                    (string)($cam['connection_status'] ?? 'Belum Terhubung / Offline'),
                    (string)($cam['camera_condition'] ?? 'Belum diperiksa'),
                ]);
            }
        }
    } elseif ($moduleKey === 'zoss' && !empty($body['zoss_location'])) {
        $zoss = $body['zoss_location'];
        $stmt = $pdo->prepare('SELECT id FROM zoss_locations WHERE facility_id = ?');
        $stmt->execute([$facilityId]);
        if (!$stmt->fetch()) {
            insertSubmoduleRecordsPhp($pdo, $facilityId, $cat, $name, $locationName, $conditionStatus, $operationalStatus, $body);
            return;
        }
        $pdo->prepare(
            'UPDATE zoss_locations SET school_name = COALESCE(?, school_name), road_name = COALESCE(?, road_name), construction_year = ? WHERE facility_id = ?'
        )->execute([
            toNullableText($zoss['school_name'] ?? null) ?: $name,
            toNullableText($zoss['road_name'] ?? null) ?: $locationName,
            toNullableNumber($zoss['construction_year'] ?? ($body['installation_year'] ?? null)),
            $facilityId,
        ]);
    } elseif ($moduleKey === 'pju_conventional') {
        $stmt = $pdo->prepare('SELECT id FROM conventional_pju WHERE facility_id = ?');
        $stmt->execute([$facilityId]);
        $cpju = $stmt->fetch();
        if (!$cpju) {
            insertSubmoduleRecordsPhp($pdo, $facilityId, $cat, $name, $locationName, $conditionStatus, $operationalStatus, $body);
            return;
        }
        $cpjuId = (int)$cpju['id'];
        if (!empty($body['conventional_pju'])) {
            $cp = $body['conventional_pju'];
            $pdo->prepare(
                'UPDATE conventional_pju SET pju_code = COALESCE(?, pju_code), pole_count = ?, lit_road_length_m = ?, pole_height_m = ?, pole_type = ?, operational_status = ? WHERE id = ?'
            )->execute([
                toNullableText($cp['pju_code'] ?? null),
                toNullableNumber($cp['pole_count'] ?? null),
                toNullableNumber($cp['lit_road_length_m'] ?? null),
                toNullableNumber($cp['pole_height_m'] ?? null),
                toNullableText($cp['pole_type'] ?? null),
                (string)($cp['operational_status'] ?? 'Belum Diperiksa'),
                $cpjuId,
            ]);
        }
        if (!empty($body['conventional_pju_panel'])) {
            $pnl = $body['conventional_pju_panel'];
            $pStmt = $pdo->prepare('SELECT id FROM conventional_pju_panels WHERE conventional_pju_id = ?');
            $pStmt->execute([$cpjuId]);
            if ($pStmt->fetch()) {
                $pdo->prepare('UPDATE conventional_pju_panels SET pln_customer_id = ?, installed_power_va = ?, panel_condition = ? WHERE conventional_pju_id = ?')
                    ->execute([toNullableText($pnl['pln_customer_id'] ?? null), toNullableNumber($pnl['installed_power_va'] ?? null), toNullableText($pnl['panel_condition'] ?? null), $cpjuId]);
            }
        }
        if (!empty($body['conventional_pju_lamp'])) {
            $lmp = $body['conventional_pju_lamp'];
            $lStmt = $pdo->prepare('SELECT id FROM conventional_pju_lamps WHERE conventional_pju_id = ?');
            $lStmt->execute([$cpjuId]);
            if ($lStmt->fetch()) {
                $pdo->prepare('UPDATE conventional_pju_lamps SET lamp_type = ?, brand_type = ?, lamp_power_watt = ?, lighting_status = ? WHERE conventional_pju_id = ?')
                    ->execute([toNullableText($lmp['lamp_type'] ?? null), toNullableText($lmp['brand_type'] ?? null), toNullableNumber($lmp['lamp_power_watt'] ?? null), (string)($lmp['lighting_status'] ?? 'Belum Diperiksa'), $cpjuId]);
            }
        }
    } elseif ($moduleKey === 'pju_solar') {
        $stmt = $pdo->prepare('SELECT id FROM solar_pju WHERE facility_id = ?');
        $stmt->execute([$facilityId]);
        $spju = $stmt->fetch();
        if (!$spju) {
            insertSubmoduleRecordsPhp($pdo, $facilityId, $cat, $name, $locationName, $conditionStatus, $operationalStatus, $body);
            return;
        }
        $spjuId = (int)$spju['id'];
        if (!empty($body['solar_pju'])) {
            $sp = $body['solar_pju'];
            $pdo->prepare(
                'UPDATE solar_pju SET pju_code = COALESCE(?, pju_code), unit_count = ?, pole_height_m = ?, pole_type = ?, operational_status = ? WHERE id = ?'
            )->execute([
                toNullableText($sp['pju_code'] ?? null),
                toNullableNumber($sp['unit_count'] ?? null),
                toNullableNumber($sp['pole_height_m'] ?? null),
                toNullableText($sp['pole_type'] ?? null),
                (string)($sp['operational_status'] ?? 'Belum Diperiksa'),
                $spjuId,
            ]);
        }
        if (!empty($body['solar_pju_panel'])) {
            $pnl = $body['solar_pju_panel'];
            $pdo->prepare('UPDATE solar_pju_panels SET panel_type = ?, capacity_wp = ?, brand_model = ? WHERE solar_pju_id = ?')
                ->execute([toNullableText($pnl['panel_type'] ?? null), toNullableNumber($pnl['capacity_wp'] ?? null), toNullableText($pnl['brand_model'] ?? null), $spjuId]);
        }
        if (!empty($body['solar_pju_battery'])) {
            $bat = $body['solar_pju_battery'];
            $pdo->prepare('UPDATE solar_pju_batteries SET battery_type = ?, voltage_v = ?, capacity_ah = ? WHERE solar_pju_id = ?')
                ->execute([toNullableText($bat['battery_type'] ?? null), toNullableNumber($bat['voltage_v'] ?? null), toNullableNumber($bat['capacity_ah'] ?? null), $spjuId]);
        }
        if (!empty($body['solar_pju_controller'])) {
            $ctrl = $body['solar_pju_controller'];
            $pdo->prepare('UPDATE solar_pju_controllers SET controller_type = ?, system_voltage_v = ?, current_capacity_a = ? WHERE solar_pju_id = ?')
                ->execute([toNullableText($ctrl['controller_type'] ?? null), toNullableNumber($ctrl['system_voltage_v'] ?? null), toNullableNumber($ctrl['current_capacity_a'] ?? null), $spjuId]);
        }
        if (!empty($body['solar_pju_lamp'])) {
            $lmp = $body['solar_pju_lamp'];
            $pdo->prepare('UPDATE solar_pju_lamps SET led_type = ?, lamp_power_watt = ?, lighting_status = ? WHERE solar_pju_id = ?')
                ->execute([toNullableText($lmp['led_type'] ?? null), toNullableNumber($lmp['lamp_power_watt'] ?? null), (string)($lmp['lighting_status'] ?? 'Belum Diperiksa'), $spjuId]);
        }
    }
}

function handleFacilitiesRoutes(PDO $pdo, string $method, string $route): bool
{
    if ($route === '/facilities' && $method === 'GET') {
        Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $rows = queryFacilitiesBasePhp($pdo);
        $moduleKey = isset($_GET['module']) ? trim((string)$_GET['module']) : null;
        if ($moduleKey) {
            $rows = array_values(array_filter($rows, static fn($r): bool => $r['module_key'] === $moduleKey));
        }

        $histStmt = $pdo->prepare('SELECT * FROM facility_history WHERE facility_id = ? ORDER BY created_at DESC, id DESC LIMIT 50');
        foreach ($rows as &$fac) {
            $id = (int)$fac['id'];
            $histStmt->execute([$id]);
            $fac['history'] = $histStmt->fetchAll();

            if ($fac['module_key'] === 'apill') {
                $s = $pdo->prepare('SELECT * FROM traffic_lights WHERE facility_id = ?');
                $s->execute([$id]);
                $fac['traffic_light'] = $s->fetch() ?: null;
            } elseif ($fac['module_key'] === 'atcs_cctv') {
                $s = $pdo->prepare('SELECT * FROM atcs_locations WHERE facility_id = ?');
                $s->execute([$id]);
                $atcsLoc = $s->fetch() ?: null;
                $fac['atcs_location'] = $atcsLoc;
                if ($atcsLoc) {
                    $ds = $pdo->prepare('SELECT * FROM atcs_devices WHERE atcs_location_id = ?');
                    $ds->execute([(int)$atcsLoc['id']]);
                    $fac['atcs_devices'] = $ds->fetchAll();
                } else {
                    $fac['atcs_devices'] = [];
                }
                $cs = $pdo->prepare('SELECT * FROM cctv_cameras WHERE facility_id = ?');
                $cs->execute([$id]);
                $fac['cctv_cameras'] = $cs->fetchAll();
            } elseif ($fac['module_key'] === 'zoss') {
                $s = $pdo->prepare('SELECT * FROM zoss_locations WHERE facility_id = ?');
                $s->execute([$id]);
                $zoss = $s->fetch() ?: null;
                $fac['zoss_location'] = $zoss;
                if ($zoss) {
                    $is = $pdo->prepare('SELECT * FROM zoss_facility_items WHERE zoss_location_id = ?');
                    $is->execute([(int)$zoss['id']]);
                    $fac['zoss_items'] = $is->fetchAll();
                } else {
                    $fac['zoss_items'] = [];
                }
            } elseif ($fac['module_key'] === 'pju_conventional') {
                $s = $pdo->prepare('SELECT * FROM conventional_pju WHERE facility_id = ?');
                $s->execute([$id]);
                $cpju = $s->fetch() ?: null;
                $fac['conventional_pju'] = $cpju;
                if ($cpju) {
                    $ps = $pdo->prepare('SELECT * FROM conventional_pju_panels WHERE conventional_pju_id = ?');
                    $ps->execute([(int)$cpju['id']]);
                    $fac['conventional_pju_panel'] = $ps->fetch() ?: null;
                    $ls = $pdo->prepare('SELECT * FROM conventional_pju_lamps WHERE conventional_pju_id = ?');
                    $ls->execute([(int)$cpju['id']]);
                    $fac['conventional_pju_lamp'] = $ls->fetch() ?: null;
                }
            } elseif ($fac['module_key'] === 'pju_solar') {
                $s = $pdo->prepare('SELECT * FROM solar_pju WHERE facility_id = ?');
                $s->execute([$id]);
                $spju = $s->fetch() ?: null;
                $fac['solar_pju'] = $spju;
                if ($spju) {
                    $spId = (int)$spju['id'];
                    $fac['solar_pju_panel'] = dbPrepareOne($pdo, 'SELECT * FROM solar_pju_panels WHERE solar_pju_id = ?', [$spId]) ?: null;
                    $fac['solar_pju_battery'] = dbPrepareOne($pdo, 'SELECT * FROM solar_pju_batteries WHERE solar_pju_id = ?', [$spId]) ?: null;
                    $fac['solar_pju_controller'] = dbPrepareOne($pdo, 'SELECT * FROM solar_pju_controllers WHERE solar_pju_id = ?', [$spId]) ?: null;
                    $fac['solar_pju_lamp'] = dbPrepareOne($pdo, 'SELECT * FROM solar_pju_lamps WHERE solar_pju_id = ?', [$spId]) ?: null;
                }
            }
        }
        unset($fac);
        respondJson(200, ['facilities' => $rows]);
    }

    if ($route === '/facilities/integrity-check' && $method === 'GET') {
        Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $rows = queryFacilitiesBasePhp($pdo);
        $issues = [];
        foreach ($rows as $fac) {
            $dup = detectDuplicateFacilityPhp($fac, $rows, (int)$fac['id']);
            if (!empty($dup['matches'])) {
                $issues[] = [
                    'facility_id' => (int)$fac['id'],
                    'inventory_code' => $fac['inventory_code'],
                    'name' => $fac['name'],
                    'district_name' => $fac['district_name'],
                    'issue_type' => 'duplicate',
                    'severity' => 'Tinggi',
                    'description' => $dup['matches'][0]['reason'] . ' (' . $dup['matches'][0]['inventory_code'] . ')',
                ];
            }
            if (empty($fac['road_segment_id']) || $fac['road_verification_status'] === 'Belum Terverifikasi') {
                $issues[] = [
                    'facility_id' => (int)$fac['id'],
                    'inventory_code' => $fac['inventory_code'],
                    'name' => $fac['name'],
                    'district_name' => $fac['district_name'],
                    'issue_type' => 'unverified_road',
                    'severity' => 'Sedang',
                    'description' => 'Belum terhubung ke master ruas jalan nasional Sulawesi Selatan (status: Belum Terverifikasi).',
                ];
            }
            if ($fac['latitude'] === null || $fac['longitude'] === null) {
                $issues[] = [
                    'facility_id' => (int)$fac['id'],
                    'inventory_code' => $fac['inventory_code'],
                    'name' => $fac['name'],
                    'district_name' => $fac['district_name'],
                    'issue_type' => 'missing_coordinates',
                    'severity' => 'Sedang',
                    'description' => 'Titik koordinat lintang/bujur belum dilengkapi.',
                ];
            }
            if (empty($fac['subcategory_id'])) {
                $issues[] = [
                    'facility_id' => (int)$fac['id'],
                    'inventory_code' => $fac['inventory_code'],
                    'name' => $fac['name'],
                    'district_name' => $fac['district_name'],
                    'issue_type' => 'missing_subcategory',
                    'severity' => 'Rendah',
                    'description' => 'Subkategori perlengkapan belum dipilih.',
                ];
            }
            if (empty($fac['procurement_year']) || empty($fac['surveyor_name'])) {
                $issues[] = [
                    'facility_id' => (int)$fac['id'],
                    'inventory_code' => $fac['inventory_code'],
                    'name' => $fac['name'],
                    'district_name' => $fac['district_name'],
                    'issue_type' => 'incomplete_metadata',
                    'severity' => 'Rendah',
                    'description' => 'Tahun pengadaan atau nama petugas pendata masih kosong.',
                ];
            }
        }
        respondJson(200, [
            'summary' => [
                'total_assets' => count($rows),
                'total_issues' => count($issues),
                'duplicates' => count(array_filter($issues, static fn($i) => $i['issue_type'] === 'duplicate')),
                'unverified_roads' => count(array_filter($issues, static fn($i) => $i['issue_type'] === 'unverified_road')),
                'missing_coordinates' => count(array_filter($issues, static fn($i) => $i['issue_type'] === 'missing_coordinates')),
                'missing_subcategories' => count(array_filter($issues, static fn($i) => $i['issue_type'] === 'missing_subcategory')),
                'incomplete_metadata' => count(array_filter($issues, static fn($i) => $i['issue_type'] === 'incomplete_metadata')),
            ],
            'issues' => $issues,
        ]);
    }

    if ($route === '/facilities' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
        $body = jsonInput();
        $name = trim((string)($body['name'] ?? ''));
        $categoryId = (int)($body['category_id'] ?? 0);
        $subcategoryId = toNullableNumber($body['subcategory_id'] ?? null);
        $province = toNullableText($body['province'] ?? null) ?: 'Sulawesi Selatan';
        $districtId = (int)($body['district_id'] ?? 0);
        $subdistrict = toNullableText($body['subdistrict'] ?? null);
        $locationName = trim((string)($body['location_name'] ?? ''));
        $roadSegmentId = toNullableNumber($body['road_segment_id'] ?? null);
        $sta = toNullableText($body['sta'] ?? null);
        $latitude = toNullableNumber($body['latitude'] ?? null);
        $longitude = toNullableNumber($body['longitude'] ?? null);
        $procurementYear = toNullableNumber($body['procurement_year'] ?? null);
        $installationYear = toNullableNumber($body['installation_year'] ?? null);
        $unitCount = max(1, (int)round((float)($body['unit_count'] ?? 1)));
        $unitLabel = toNullableText($body['unit_label'] ?? null) ?: 'Unit';
        $brandModel = toNullableText($body['brand_model'] ?? null);
        $technicalSpecs = toNullableText($body['technical_specs'] ?? null);
        $lastInspectionDate = toNullableText($body['last_inspection_date'] ?? null);
        $surveyorName = toNullableText($body['surveyor_name'] ?? null) ?: $user['full_name'];
        $assetOwnerId = (int)($body['asset_owner_id'] ?? 1);
        $managingId = (int)($body['managing_institution_id'] ?? 1);
        $maintId = (int)($body['maintenance_institution_id'] ?? 1);

        if (strlen($name) < 3 || !$categoryId || !$districtId || strlen($locationName) < 3) {
            respondJson(400, ['error' => 'Nama fasilitas, kategori, kabupaten/kota, dan lokasi patokan wajib diisi.']);
        }
        if (($latitude !== null && ($latitude < -11 || $latitude > 6)) || ($longitude !== null && ($longitude < 95 || $longitude > 141))) {
            respondJson(400, ['error' => 'Koordinat lintang/bujur di luar cakupan wilayah Indonesia.']);
        }

        $catStmt = $pdo->prepare('SELECT id, code, module_key FROM facility_categories WHERE id = ?');
        $catStmt->execute([$categoryId]);
        $cat = $catStmt->fetch();
        if (!$cat) {
            respondJson(400, ['error' => 'Kategori fasilitas tidak valid.']);
        }

        $roadVerification = 'Belum Terverifikasi';
        if ($roadSegmentId !== null) {
            $rStmt = $pdo->prepare('SELECT id, verification_status FROM road_segments WHERE id = ?');
            $rStmt->execute([(int)$roadSegmentId]);
            $road = $rStmt->fetch();
            if (!$road) {
                respondJson(400, ['error' => 'Ruas jalan referensi tidak ditemukan.']);
            }
            $roadVerification = $road['verification_status'] === 'Terverifikasi' ? 'Terverifikasi' : 'Belum Terverifikasi';
        }

        $conditionStatus = normalizeConditionStatus($body['condition_status'] ?? null, 'Belum Disurvei');
        $operationalStatus = normalizeOperationalStatus($body['operational_status'] ?? null, $conditionStatus);
        $requestedVer = trim((string)($body['verification_status'] ?? 'Belum Diverifikasi')) ?: 'Belum Diverifikasi';
        if ($requestedVer === 'Terverifikasi') {
            $elig = checkFacilityVerificationEligibilityPhp([
                'latitude' => $latitude,
                'longitude' => $longitude,
                'road_segment_id' => $roadSegmentId,
                'condition_status' => $conditionStatus,
            ]);
            if (!$elig['eligible']) {
                respondJson(400, [
                    'error' => 'Status "Terverifikasi" ditolak karena data wajib belum lengkap: ' . implode(', ', $elig['missing']) . '.',
                    'missing_fields' => $elig['missing'],
                ]);
            }
        }
        $generatedCode = toNullableText($body['inventory_code'] ?? null)
            ?: generateInventoryCodePhp($pdo, (string)$cat['code'], $procurementYear ? (int)$procurementYear : null);

        $existingRows = queryFacilitiesBasePhp($pdo);
        $dupCheck = detectDuplicateFacilityPhp([
            'inventory_code' => $generatedCode,
            'name' => $name,
            'category_id' => $categoryId,
            'district_id' => $districtId,
            'location_name' => $locationName,
            'latitude' => $latitude,
            'longitude' => $longitude,
        ], $existingRows);

        if ($dupCheck['hasExactCode']) {
            respondJson(409, ['error' => "Kode inventarisasi '{$generatedCode}' sudah digunakan."]);
        }
        if (!empty($dupCheck['matches']) && empty($body['allow_duplicate'])) {
            respondJson(409, [
                'error' => "Terindikasi potensi data duplikat: {$dupCheck['matches'][0]['reason']} ({$dupCheck['matches'][0]['inventory_code']}).",
                'duplicate_warning' => true,
                'matches' => $dupCheck['matches'],
            ]);
        }

        $dupNote = !empty($dupCheck['matches'])
            ? 'Disimpan dengan penanda potensi duplikat terhadap ' . implode(', ', array_column($dupCheck['matches'], 'inventory_code'))
            : null;

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO locations (district_id, road_segment_id, location_name, sta, latitude, longitude, address_detail)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            )->execute([$districtId, $roadSegmentId, $locationName, $sta, $latitude, $longitude, toNullableText($body['notes'] ?? null)]);
            $locationId = (int)$pdo->lastInsertId();

            $pdo->prepare(
                'INSERT INTO facilities (
                    inventory_code, name, category_id, subcategory_id, location_id,
                    province, district_id, subdistrict, road_segment_id, road_verification_status,
                    sta, latitude, longitude, procurement_year, installation_year,
                    unit_count, unit_label, brand_model, technical_specs,
                    condition_status, operational_status, last_inspection_date, surveyor_name, duplicate_flag_note,
                    asset_owner_id, managing_institution_id, maintenance_institution_id,
                    bptd_authority_status, budget_source, asset_control_status,
                    inventory_status, verification_status, notes, created_by
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $generatedCode, $name, $categoryId, $subcategoryId, $locationId,
                $province, $districtId, $subdistrict, $roadSegmentId, $roadVerification,
                $sta, $latitude, $longitude, $procurementYear, $installationYear,
                $unitCount, $unitLabel, $brandModel, $technicalSpecs,
                $conditionStatus, $operationalStatus, $lastInspectionDate, $surveyorName, $dupNote,
                $assetOwnerId, $managingId, $maintId,
                $body['bptd_authority_status'] ?? 'Kewenangan Penuh BPTD',
                toNullableText($body['budget_source'] ?? null),
                $body['asset_control_status'] ?? 'Aset Milik BPTD',
                $body['inventory_status'] ?? 'Terdata',
                $requestedVer,
                toNullableText($body['notes'] ?? null),
                $user['id'],
            ]);
            $facilityId = (int)$pdo->lastInsertId();

            insertSubmoduleRecordsPhp($pdo, $facilityId, $cat, $name, $locationName, $conditionStatus, $operationalStatus, $body);

            $pdo->prepare(
                "INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by, changed_by_name)
                 VALUES (?, 'Inventarisasi Awal', ?, ?, ?, ?)"
            )->execute([
                $facilityId,
                "Inventarisasi baru {$generatedCode} ({$conditionStatus} / {$operationalStatus})",
                json_encode(['inventory_code' => $generatedCode, 'name' => $name, 'condition_status' => $conditionStatus, 'operational_status' => $operationalStatus]),
                $user['id'],
                $user['full_name'],
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            logServerException('facilities.create', $e);
            respondJson(500, ['error' => 'Gagal menyimpan data fasilitas baru ke database.']);
        }

        logAudit($pdo, $user, 'Tambah Fasilitas', 'facilities', (string)$facilityId, "Menambah fasilitas {$generatedCode} ({$name})");
        respondJson(201, ['id' => $facilityId, 'inventory_code' => $generatedCode, 'road_verification_status' => $roadVerification, 'warnings' => []]);
    }

    if ($route === '/facilities/import' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
        $body = jsonInput();
        $rows = is_array($body['rows'] ?? null) ? $body['rows'] : [];
        $skipDuplicates = ($body['skip_duplicates'] ?? true) !== false;
        $importSource = trim((string)($body['import_source'] ?? '')) === 'google_sheets' ? 'Google Sheets' : 'Excel / CSV';
        if (empty($rows)) {
            respondJson(400, ['error' => 'Tidak ada baris inventarisasi untuk diimpor.']);
        }

        $inserted = 0;
        $skipped = 0;
        $flagged = 0;
        $errors = [];
        $failedRows = [];
        $existingRows = queryFacilitiesBasePhp($pdo);

        $pdo->beginTransaction();
        try {
            foreach ($rows as $idx => $r) {
                $rowNum = $idx + 1;
                $name = trim((string)($r['name'] ?? ''));
                $catId = (int)($r['category_id'] ?? 0);
                $distId = (int)($r['district_id'] ?? 0);
                $locName = trim((string)($r['location_name'] ?? $name));
                $lat = toNullableNumber($r['latitude'] ?? null);
                $lon = toNullableNumber($r['longitude'] ?? null);
                $procYear = toNullableNumber($r['procurement_year'] ?? null);
                $instYear = toNullableNumber($r['installation_year'] ?? null);
                $rawCode = toNullableText($r['inventory_code'] ?? null);

                if (strlen($name) < 3 || !$catId || !$distId || strlen($locName) < 3) {
                    $skipped++;
                    $msg = 'Nama fasilitas, kategori, kabupaten/kota, dan lokasi wajib diisi (min 3 karakter).';
                    $errors[] = "Baris {$rowNum}: {$msg}";
                    $failedRows[] = ['row' => $rowNum, 'inventory_code' => $rawCode, 'name' => $name ?: '-', 'reasons' => [$msg]];
                    continue;
                }
                if ($lat !== null || $lon !== null) {
                    if ($lat === null || $lon === null || !isValidSulselCoordinatePhp((float)$lat, (float)$lon)) {
                        $skipped++;
                        $msg = 'Koordinat lintang/bujur harus lengkap dan berada di wilayah Sulawesi Selatan (Lintang -7.8 s.d. -1.5, Bujur 118.2 s.d. 122.2).';
                        $errors[] = "Baris {$rowNum}: {$msg}";
                        $failedRows[] = ['row' => $rowNum, 'inventory_code' => $rawCode, 'name' => $name, 'reasons' => [$msg]];
                        continue;
                    }
                }
                if (($procYear !== null && ($procYear < 1970 || $procYear > 2100)) || ($instYear !== null && ($instYear < 1970 || $instYear > 2100))) {
                    $skipped++;
                    $msg = 'Tahun pengadaan/pemasangan harus antara 1970 dan 2100.';
                    $errors[] = "Baris {$rowNum}: {$msg}";
                    $failedRows[] = ['row' => $rowNum, 'inventory_code' => $rawCode, 'name' => $name, 'reasons' => [$msg]];
                    continue;
                }

                $catStmt = $pdo->prepare('SELECT id, code, module_key FROM facility_categories WHERE id = ?');
                $catStmt->execute([$catId]);
                $cat = $catStmt->fetch();
                if (!$cat) {
                    $skipped++;
                    $msg = 'Kategori fasilitas tidak valid.';
                    $errors[] = "Baris {$rowNum}: {$msg}";
                    $failedRows[] = ['row' => $rowNum, 'inventory_code' => $rawCode, 'name' => $name, 'reasons' => [$msg]];
                    continue;
                }
                $roadSegId = toNullableNumber($r['road_segment_id'] ?? null);
                $roadVer = $roadSegId ? 'Terverifikasi' : 'Belum Terverifikasi';
                $cond = normalizeConditionStatus($r['condition_status'] ?? null, 'Belum Disurvei');
                $op = normalizeOperationalStatus($r['operational_status'] ?? null, $cond);
                $code = $rawCode ?: generateInventoryCodePhp($pdo, (string)$cat['code'], $procYear ? (int)$procYear : null);

                $dup = detectDuplicateFacilityPhp([
                    'inventory_code' => $code, 'name' => $name, 'category_id' => $catId,
                    'district_id' => $distId, 'location_name' => $locName, 'latitude' => $lat, 'longitude' => $lon,
                ], $existingRows);

                if ($dup['hasExactCode'] || (!empty($dup['matches']) && $skipDuplicates)) {
                    $skipped++;
                    $dupMsg = $dup['hasExactCode']
                        ? "Kode inventarisasi '{$code}' sudah terdaftar"
                        : "Terindikasi duplikat dengan {$dup['matches'][0]['inventory_code']}";
                    $errors[] = "Baris {$rowNum}: {$dupMsg}.";
                    $failedRows[] = ['row' => $rowNum, 'inventory_code' => $code, 'name' => $name, 'reasons' => [$dupMsg]];
                    continue;
                }
                $dupNote = !empty($dup['matches']) ? "Impor {$importSource} dengan penanda potensi duplikat ({$dup['matches'][0]['inventory_code']})" : null;
                if ($dupNote) {
                    $flagged++;
                }

                $pdo->prepare('INSERT INTO locations (district_id, road_segment_id, location_name, sta, latitude, longitude, address_detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
                    ->execute([$distId, $roadSegId, $locName, toNullableText($r['sta'] ?? null), $lat, $lon, toNullableText($r['notes'] ?? null)]);
                $locId = (int)$pdo->lastInsertId();

                $pdo->prepare(
                    "INSERT INTO facilities (
                        inventory_code, name, category_id, subcategory_id, location_id,
                        province, district_id, subdistrict, road_segment_id, road_verification_status,
                        sta, latitude, longitude, procurement_year, installation_year,
                        unit_count, unit_label, brand_model, technical_specs,
                        condition_status, operational_status, last_inspection_date, surveyor_name, duplicate_flag_note,
                        asset_owner_id, managing_institution_id, maintenance_institution_id,
                        bptd_authority_status, budget_source, asset_control_status,
                        inventory_status, verification_status, notes, created_by
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 'Kewenangan Penuh BPTD', 'APBN', 'Aset Milik BPTD', 'Terdata', 'Belum Diverifikasi', ?, ?)"
                )->execute([
                    $code, $name, $catId, toNullableNumber($r['subcategory_id'] ?? null), $locId,
                    toNullableText($r['province'] ?? null) ?: 'Sulawesi Selatan', $distId, toNullableText($r['subdistrict'] ?? null),
                    $roadSegId, $roadVer, toNullableText($r['sta'] ?? null), $lat, $lon, $procYear,
                    $instYear, max(1, (int)($r['unit_count'] ?? 1)),
                    toNullableText($r['unit_label'] ?? null) ?: 'Unit', toNullableText($r['brand_model'] ?? null),
                    toNullableText($r['technical_specs'] ?? null), $cond, $op, toNullableText($r['last_inspection_date'] ?? null),
                    toNullableText($r['surveyor_name'] ?? null) ?: $user['full_name'], $dupNote, toNullableText($r['notes'] ?? null), $user['id'],
                ]);
                $newId = (int)$pdo->lastInsertId();

                if ($cat['module_key'] === 'apill') {
                    $rawSys = strtoupper(trim((string)($r['apill_system'] ?? '')));
                    $apillSys = match ($rawSys) {
                        'ATCS' => 'ATCS',
                        'SEMI ATCS', 'SEMI-ATCS' => 'SEMI ATCS',
                        'OTONOM', 'FLASH', 'FLASHING', 'KEDIP' => 'OTONOM',
                        default => 'OTONOM',
                    };
                    $pdo->prepare(
                        "INSERT INTO traffic_lights (
                            facility_id, intersection_name, intersection_type, controller_type,
                            phase_count, cycle_time_sec, phase_durations_json, timing_mode,
                            installation_year, physical_condition, operational_status
                         ) VALUES (?, ?, 'Bersinyal', ?, ?, ?, ?, ?, ?, ?, ?)"
                    )->execute([
                        $newId,
                        $locName,
                        $apillSys,
                        toNullableNumber($r['apill_phase_count'] ?? null),
                        toNullableNumber($r['apill_cycle_time_sec'] ?? null),
                        toNullableText($r['apill_phase_durations_json'] ?? null),
                        toNullableText($r['apill_timing_mode'] ?? null),
                        $instYear ?: $procYear,
                        $cond,
                        $op,
                    ]);
                }

                $pdo->prepare('INSERT INTO facility_history (facility_id, event_type, summary, new_data_json, changed_by, changed_by_name) VALUES (?, ?, ?, ?, ?, ?)')
                    ->execute([
                        $newId,
                        "Impor {$importSource}",
                        "Impor data inventarisasi {$code} dari {$importSource} ({$cond} / {$op})",
                        json_encode(['inventory_code' => $code, 'name' => $name, 'road_verification_status' => $roadVer]),
                        $user['id'],
                        $user['full_name'],
                    ]);
                $existingRows[] = [
                    'id' => $newId, 'inventory_code' => $code, 'name' => $name, 'category_id' => $catId,
                    'district_id' => $distId, 'location_name' => $locName, 'latitude' => $lat, 'longitude' => $lon,
                ];
                $inserted++;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            logServerException('facilities.import', $e);
            respondJson(500, ['error' => 'Gagal mengimpor data inventarisasi ke database. Seluruh baris dalam batch dibatalkan.']);
        }

        logAudit($pdo, $user, "Impor Inventarisasi {$importSource}", 'facilities', 'batch', "Impor {$importSource}: {$inserted} ditambah, {$skipped} dilewati, {$flagged} ditandai potensi duplikat");
        respondJson(201, ['inserted' => $inserted, 'skipped' => $skipped, 'flagged_duplicates' => $flagged, 'errors' => $errors, 'failed_rows' => $failedRows]);
    }

    if ($route === '/facilities/revert-incomplete-verification' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
        $body = jsonInput();
        $filterIds = [];
        if (is_array($body['facility_ids'] ?? null)) {
            foreach ($body['facility_ids'] as $fid) {
                $intId = (int)$fid;
                if ($intId > 0) {
                    $filterIds[$intId] = true;
                }
            }
        }

        $verifiedRows = dbPrepareAll(
            $pdo,
            "SELECT id, inventory_code, name, latitude, longitude, road_segment_id, condition_status, verification_status
             FROM facilities
             WHERE verification_status = 'Terverifikasi'"
        );

        $toRevert = [];
        foreach ($verifiedRows as $fac) {
            $fid = (int)$fac['id'];
            if (!empty($filterIds) && !isset($filterIds[$fid])) {
                continue;
            }
            $elig = checkFacilityVerificationEligibilityPhp($fac);
            if (!$elig['eligible']) {
                $fac['missing_fields'] = $elig['missing'];
                $toRevert[] = $fac;
            }
        }

        if (empty($toRevert)) {
            respondJson(200, ['ok' => true, 'reverted' => 0, 'reverted_ids' => []]);
        }

        $updStmt = $pdo->prepare(
            "UPDATE facilities
             SET verification_status = 'Perlu Verifikasi', verified_by = NULL, verified_at = NULL, updated_at = NOW()
             WHERE id = ?"
        );
        $histStmt = $pdo->prepare(
            "INSERT INTO facility_history (facility_id, event_type, summary, previous_data_json, new_data_json, changed_by, changed_by_name)
             VALUES (?, 'Pemulihan Status Verifikasi', ?, ?, ?, ?, ?)"
        );

        $revertedIds = [];
        $pdo->beginTransaction();
        try {
            foreach ($toRevert as $fac) {
                $fid = (int)$fac['id'];
                $missingList = implode(', ', $fac['missing_fields']);
                $updStmt->execute([$fid]);
                $histStmt->execute([
                    $fid,
                    "Status dikembalikan dari Terverifikasi ke Perlu Verifikasi (data belum lengkap: {$missingList})",
                    json_encode(['verification_status' => 'Terverifikasi']),
                    json_encode(['verification_status' => 'Perlu Verifikasi', 'missing_fields' => $fac['missing_fields']]),
                    $user['id'],
                    $user['full_name'],
                ]);
                $revertedIds[] = $fid;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            logServerException('facilities.revert_incomplete_verification', $e);
            respondJson(500, ['error' => 'Gagal mengembalikan status verifikasi fasilitas yang datanya belum lengkap.']);
        }

        $countReverted = count($revertedIds);
        logAudit(
            $pdo,
            $user,
            'Kembalikan Status Verifikasi Massal',
            'facilities',
            'batch',
            "Mengembalikan {$countReverted} fasilitas berstatus Terverifikasi dengan data kosong ke 'Perlu Verifikasi'"
        );
        respondJson(200, ['ok' => true, 'reverted' => $countReverted, 'reverted_ids' => $revertedIds]);
    }

    if (preg_match('#^/facilities/(\d+)$#', $route, $m)) {
        $id = (int)$m[1];
        if ($method === 'PATCH') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
            $stmt = $pdo->prepare('SELECT f.*, l.location_name FROM facilities f INNER JOIN locations l ON l.id = f.location_id WHERE f.id = ?');
            $stmt->execute([$id]);
            $existing = $stmt->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Fasilitas tidak ditemukan.']);
            }
            $body = jsonInput();
            $canVerify = in_array($user['role'], ['super_admin', 'admin'], true);
            $nextVer = ($canVerify && !empty($body['verification_status'])) ? (string)$body['verification_status'] : (string)$existing['verification_status'];
            $nextCatId = (int)($body['category_id'] ?? $existing['category_id']);
            $nextSubId = array_key_exists('subcategory_id', $body) ? toNullableNumber($body['subcategory_id']) : $existing['subcategory_id'];
            $nextDistId = (int)($body['district_id'] ?? $existing['district_id']);
            $nextRoadId = array_key_exists('road_segment_id', $body) ? toNullableNumber($body['road_segment_id']) : $existing['road_segment_id'];
            $nextRoadVer = $nextRoadId ? 'Terverifikasi' : 'Belum Terverifikasi';
            $nextCond = !empty($body['condition_status'])
                ? normalizeConditionStatus((string)$body['condition_status'], 'Belum Disurvei')
                : normalizeConditionStatus((string)$existing['condition_status'], 'Belum Disurvei');
            $nextOp = !empty($body['operational_status'])
                ? normalizeOperationalStatus((string)$body['operational_status'], $nextCond)
                : normalizeOperationalStatus((string)($existing['operational_status'] ?? ''), $nextCond);
            $nextLat = array_key_exists('latitude', $body) ? toNullableNumber($body['latitude']) : toNullableNumber($existing['latitude']);
            $nextLon = array_key_exists('longitude', $body) ? toNullableNumber($body['longitude']) : toNullableNumber($existing['longitude']);
            $nextSta = array_key_exists('sta', $body) ? toNullableText($body['sta']) : $existing['sta'];

            if (($nextLat !== null && ($nextLat < -11 || $nextLat > 6)) || ($nextLon !== null && ($nextLon < 95 || $nextLon > 141))) {
                respondJson(400, ['error' => 'Koordinat lintang/bujur di luar cakupan wilayah Indonesia.']);
            }
            if ($nextVer === 'Terverifikasi') {
                $elig = checkFacilityVerificationEligibilityPhp([
                    'latitude' => $nextLat,
                    'longitude' => $nextLon,
                    'road_segment_id' => $nextRoadId,
                    'condition_status' => $nextCond,
                ]);
                if (!$elig['eligible']) {
                    respondJson(400, [
                        'error' => 'Status "Terverifikasi" ditolak karena data wajib belum lengkap: ' . implode(', ', $elig['missing']) . '.',
                        'missing_fields' => $elig['missing'],
                    ]);
                }
            }

            $pdo->beginTransaction();
            try {
                if (array_key_exists('location_name', $body) || array_key_exists('district_id', $body) || array_key_exists('road_segment_id', $body)) {
                    $pdo->prepare(
                        'UPDATE locations SET district_id = ?, road_segment_id = ?, location_name = COALESCE(?, location_name), sta = ?, latitude = ?, longitude = ? WHERE id = ?'
                    )->execute([$nextDistId, $nextRoadId, toNullableText($body['location_name'] ?? null), $nextSta, $nextLat, $nextLon, (int)$existing['location_id']]);
                }

                $pdo->prepare(
                    "UPDATE facilities SET
                        name = ?, category_id = ?, subcategory_id = ?, province = ?, district_id = ?, subdistrict = ?,
                        road_segment_id = ?, road_verification_status = ?, sta = ?, latitude = ?, longitude = ?,
                        procurement_year = ?, installation_year = ?, unit_count = ?, unit_label = ?,
                        brand_model = ?, technical_specs = ?,
                        condition_status = ?, operational_status = ?, last_inspection_date = ?, surveyor_name = ?,
                        asset_owner_id = ?, managing_institution_id = ?, maintenance_institution_id = ?,
                        bptd_authority_status = ?, budget_source = ?, asset_control_status = ?,
                        inventory_status = ?, verification_status = ?, notes = ?,
                        verified_by = CASE WHEN ? = 'Terverifikasi' THEN COALESCE(verified_by, ?) ELSE NULL END,
                        verified_at = CASE WHEN ? = 'Terverifikasi' THEN COALESCE(verified_at, NOW()) ELSE NULL END,
                        updated_at = NOW()
                     WHERE id = ?"
                )->execute([
                    toNullableText($body['name'] ?? null) ?: $existing['name'],
                    $nextCatId, $nextSubId,
                    toNullableText($body['province'] ?? null) ?: ($existing['province'] ?? 'Sulawesi Selatan'),
                    $nextDistId,
                    array_key_exists('subdistrict', $body) ? toNullableText($body['subdistrict']) : $existing['subdistrict'],
                    $nextRoadId, $nextRoadVer, $nextSta, $nextLat, $nextLon,
                    array_key_exists('procurement_year', $body) ? toNullableNumber($body['procurement_year']) : $existing['procurement_year'],
                    array_key_exists('installation_year', $body) ? toNullableNumber($body['installation_year']) : $existing['installation_year'],
                    max(1, (int)($body['unit_count'] ?? $existing['unit_count'])),
                    toNullableText($body['unit_label'] ?? null) ?: ($existing['unit_label'] ?? 'Unit'),
                    array_key_exists('brand_model', $body) ? toNullableText($body['brand_model']) : $existing['brand_model'],
                    array_key_exists('technical_specs', $body) ? toNullableText($body['technical_specs']) : $existing['technical_specs'],
                    $nextCond, $nextOp,
                    array_key_exists('last_inspection_date', $body) ? toNullableText($body['last_inspection_date']) : $existing['last_inspection_date'],
                    array_key_exists('surveyor_name', $body) ? toNullableText($body['surveyor_name']) : $existing['surveyor_name'],
                    (int)($body['asset_owner_id'] ?? $existing['asset_owner_id']),
                    (int)($body['managing_institution_id'] ?? $existing['managing_institution_id']),
                    (int)($body['maintenance_institution_id'] ?? $existing['maintenance_institution_id']),
                    $body['bptd_authority_status'] ?? $existing['bptd_authority_status'],
                    array_key_exists('budget_source', $body) ? toNullableText($body['budget_source']) : $existing['budget_source'],
                    $body['asset_control_status'] ?? $existing['asset_control_status'],
                    $body['inventory_status'] ?? $existing['inventory_status'],
                    $nextVer,
                    array_key_exists('notes', $body) ? toNullableText($body['notes']) : $existing['notes'],
                    $nextVer, $user['id'], $nextVer, $id,
                ]);

                $catStmt = $pdo->prepare('SELECT id, code, module_key FROM facility_categories WHERE id = ?');
                $catStmt->execute([$nextCatId]);
                $nextCat = $catStmt->fetch();
                if ($nextCat) {
                    upsertSubmoduleRecordsPhp(
                        $pdo, $id, $nextCat,
                        toNullableText($body['name'] ?? null) ?: (string)$existing['name'],
                        toNullableText($body['location_name'] ?? null) ?: (string)$existing['location_name'],
                        $nextCond, $nextOp, $body
                    );
                }

                $eventType = $nextVer !== $existing['verification_status'] ? 'Verifikasi Data' : 'Pembaruan Data';
                $pdo->prepare(
                    'INSERT INTO facility_history (facility_id, event_type, summary, previous_data_json, new_data_json, changed_by, changed_by_name) VALUES (?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $id, $eventType,
                    "{$eventType}: Kondisi {$nextCond}, Operasional {$nextOp}, Verifikasi {$nextVer}",
                    json_encode([
                        'condition_status' => $existing['condition_status'],
                        'operational_status' => $existing['operational_status'],
                        'verification_status' => $existing['verification_status'],
                        'road_segment_id' => $existing['road_segment_id'],
                    ]),
                    json_encode([
                        'condition_status' => $nextCond,
                        'operational_status' => $nextOp,
                        'verification_status' => $nextVer,
                        'road_segment_id' => $nextRoadId,
                    ]),
                    $user['id'], $user['full_name'],
                ]);
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                logServerException('facilities.update', $e);
                respondJson(500, ['error' => 'Gagal memperbarui data fasilitas di database.']);
            }

            logAudit($pdo, $user, 'Perbarui Fasilitas', 'facilities', (string)$id, "Memperbarui fasilitas {$existing['inventory_code']}");
            respondJson(200, ['ok' => true]);
        }

        if ($method === 'DELETE') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
            $stmt = $pdo->prepare('SELECT inventory_code, name FROM facilities WHERE id = ?');
            $stmt->execute([$id]);
            $existing = $stmt->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Fasilitas tidak ditemukan.']);
            }
            $pdo->prepare('DELETE FROM facilities WHERE id = ?')->execute([$id]);
            logAudit($pdo, $user, 'Hapus Fasilitas', 'facilities', (string)$id, "Menghapus fasilitas {$existing['inventory_code']} ({$existing['name']})");
            respondJson(200, ['ok' => true]);
        }
    }

    if (preg_match('#^/atcs/(\d+)/devices$#', $route, $m) && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
        $body = jsonInput();
        $deviceType = trim((string)($body['device_type'] ?? ''));
        if ($deviceType === '') {
            respondJson(400, ['error' => 'Jenis perangkat ATCS wajib diisi.']);
        }
        $pdo->prepare(
            'INSERT INTO atcs_devices (atcs_location_id, device_type, brand, model, serial_number, installation_year, condition_status, operational_status, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            (int)$m[1], $deviceType, toNullableText($body['brand'] ?? null), toNullableText($body['model'] ?? null),
            toNullableText($body['serial_number'] ?? null), toNullableNumber($body['installation_year'] ?? null),
            $body['condition_status'] ?? 'Baik', toNullableText($body['operational_status'] ?? null) ?: 'Berfungsi Normal',
            toNullableText($body['notes'] ?? null),
        ]);
        $newId = (int)$pdo->lastInsertId();
        logAudit($pdo, $user, 'Tambah Perangkat ATCS', 'atcs_devices', (string)$newId, "Menambah perangkat {$deviceType}");
        respondJson(201, ['id' => $newId]);
    }

    if (preg_match('#^/zoss/(\d+)/items$#', $route, $m) && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
        $body = jsonInput();
        $itemType = trim((string)($body['item_type'] ?? ''));
        if ($itemType === '') {
            respondJson(400, ['error' => 'Jenis fasilitas ZoSS wajib diisi.']);
        }
        $pdo->prepare(
            'INSERT INTO zoss_facility_items (zoss_location_id, item_type, quantity, unit, condition_status, notes) VALUES (?, ?, ?, ?, ?, ?)'
        )->execute([
            (int)$m[1], $itemType, toNullableNumber($body['quantity'] ?? null),
            toNullableText($body['unit'] ?? null) ?: 'Unit', $body['condition_status'] ?? 'Baik',
            toNullableText($body['notes'] ?? null),
        ]);
        $newId = (int)$pdo->lastInsertId();
        logAudit($pdo, $user, 'Tambah Item ZoSS', 'zoss_facility_items', (string)$newId, "Menambah komponen ZoSS '{$itemType}'");
        respondJson(201, ['id' => $newId]);
    }

    if ($route === '/facilities/import-gis-points' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
        $body = jsonInput();
        $points = is_array($body['points'] ?? null) ? $body['points'] : [];
        $fileName = trim((string)($body['file_name'] ?? 'titik_fasilitas.geojson'));
        if (empty($points)) {
            respondJson(400, ['error' => 'Tidak ada titik koordinat GIS untuk diterapkan.']);
        }

        $allFacilities = dbPrepareAll($pdo, 'SELECT id, inventory_code, name, location_id, latitude, longitude FROM facilities');
        $byCode = [];
        $byName = [];
        foreach ($allFacilities as $fac) {
            $byCode[strtoupper(trim((string)$fac['inventory_code']))] = $fac;
            $byName[strtoupper(trim((string)$fac['name']))] = $fac;
        }

        $updFacStmt = $pdo->prepare('UPDATE facilities SET latitude = ?, longitude = ?, updated_at = NOW() WHERE id = ?');
        $updLocStmt = $pdo->prepare('UPDATE locations SET latitude = ?, longitude = ? WHERE id = ?');
        $histStmt = $pdo->prepare(
            "INSERT INTO facility_history (facility_id, event_type, summary, previous_data_json, new_data_json, changed_by, changed_by_name)
             VALUES (?, 'Impor Koordinat GIS', ?, ?, ?, ?, ?)"
        );

        $updated = 0;
        $unmatched = 0;
        $unmatchedNames = [];

        $pdo->beginTransaction();
        try {
            foreach ($points as $pt) {
                $invCode = strtoupper(trim((string)($pt['inventory_code'] ?? '')));
                $ptName = strtoupper(trim((string)($pt['name'] ?? '')));
                $lat = toNullableNumber($pt['latitude'] ?? null);
                $lon = toNullableNumber($pt['longitude'] ?? null);

                if ($lat === null || $lon === null || $lat < -11 || $lat > 6 || $lon < 95 || $lon > 141) {
                    $unmatched++;
                    continue;
                }
                $target = ($invCode !== '' && isset($byCode[$invCode])) ? $byCode[$invCode] : (($ptName !== '' && isset($byName[$ptName])) ? $byName[$ptName] : null);
                if (!$target) {
                    $unmatched++;
                    $unmatchedNames[] = $invCode !== '' ? $invCode : ($ptName !== '' ? $ptName : 'Titik tanpa kode');
                    continue;
                }

                $updFacStmt->execute([$lat, $lon, (int)$target['id']]);
                $updLocStmt->execute([$lat, $lon, (int)$target['location_id']]);
                $histStmt->execute([
                    (int)$target['id'],
                    "Pembaruan koordinat GPS via GIS ({$fileName})",
                    json_encode(['latitude' => $target['latitude'], 'longitude' => $target['longitude']]),
                    json_encode(['latitude' => $lat, 'longitude' => $lon]),
                    $user['id'],
                    $user['full_name'],
                ]);
                $updated++;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            logServerException('facilities.import_gis', $e);
            respondJson(500, ['error' => 'Gagal mengimpor titik koordinat GIS ke database.']);
        }

        logAudit($pdo, $user, 'Impor Koordinat GIS Fasilitas', 'facilities', 'gis', "Impor GIS '{$fileName}': {$updated} koordinat fasilitas diperbarui, {$unmatched} tidak cocok");
        respondJson(200, ['updated' => $updated, 'unmatched' => $unmatched, 'unmatchedNames' => array_slice($unmatchedNames, 0, 15)]);
    }

    return false;
}
