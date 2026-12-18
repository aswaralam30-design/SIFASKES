<?php
declare(strict_types=1);

function handleOperationsRoutes(PDO $pdo, string $method, string $route): bool
{
    // ======================== PEMERIKSAAN KONDISI ========================
    if ($route === '/inspections' && $method === 'GET') {
        Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $rows = dbPrepareAll(
            $pdo,
            'SELECT i.*, f.name AS facility_name, f.inventory_code,
                    fc.name AS category_name, d.name AS district_name,
                    rs.segment_name AS road_segment_name
             FROM inspections i
             INNER JOIN facilities f ON f.id = i.facility_id
             INNER JOIN facility_categories fc ON fc.id = f.category_id
             INNER JOIN districts d ON d.id = f.district_id
             LEFT JOIN road_segments rs ON rs.id = f.road_segment_id
             ORDER BY i.inspection_date DESC, i.id DESC'
        );
        respondJson(200, ['inspections' => $rows]);
    }

    if ($route === '/inspections' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
        $body = jsonInput();
        $facilityId = (int)($body['facility_id'] ?? 0);
        $inspDate = (string)($body['inspection_date'] ?? date('Y-m-d'));
        if (!$facilityId || empty($body['physical_condition']) || empty($body['operational_status'])) {
            respondJson(400, ['error' => 'Fasilitas, kondisi fisik, dan status operasional wajib diisi.']);
        }
        $physCond = normalizeConditionStatus((string)$body['physical_condition'], 'Baik');
        $opStatus = normalizeOperationalStatus((string)$body['operational_status'], $physCond);
        $inspectorName = trim((string)($body['inspector_name'] ?? $user['full_name']));
        $code = 'INSP-' . date('Y') . '-' . substr((string)time(), -6);

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO inspections (
                    inspection_code, facility_id, inspection_date, inspector_id, inspector_name,
                    physical_condition, technical_condition, operational_status,
                    damage_type, damage_level, follow_up_recommendation, notes
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $code, $facilityId, $inspDate, $user['id'], $inspectorName,
                $physCond, toNullableText($body['technical_condition'] ?? null), $opStatus,
                toNullableText($body['damage_type'] ?? null), toNullableText($body['damage_level'] ?? null),
                toNullableText($body['follow_up_recommendation'] ?? null), toNullableText($body['notes'] ?? null),
            ]);
            $newId = (int)$pdo->lastInsertId();

            $pdo->prepare('UPDATE facilities SET condition_status = ?, operational_status = ?, last_inspection_date = ?, updated_at = NOW() WHERE id = ?')
                ->execute([$physCond, $opStatus, $inspDate, $facilityId]);
            $pdo->prepare("INSERT INTO facility_history (facility_id, event_type, summary, changed_by, changed_by_name) VALUES (?, 'Pemeriksaan Kondisi', ?, ?, ?)")
                ->execute([$facilityId, "Pemeriksaan {$code}: Kondisi {$physCond}, Operasional {$opStatus}", $user['id'], $inspectorName]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            logServerException('inspections.create', $e);
            respondJson(500, ['error' => 'Gagal menyimpan catatan pemeriksaan kondisi.']);
        }

        logAudit($pdo, $user, 'Tambah Pemeriksaan', 'inspections', (string)$newId, "Pemeriksaan {$code} pada fasilitas #{$facilityId}");
        respondJson(201, ['id' => $newId, 'inspection_code' => $code]);
    }

    if (preg_match('#^/inspections/(\d+)$#', $route, $m)) {
        $id = (int)$m[1];
        if ($method === 'PATCH') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
            $s = $pdo->prepare('SELECT * FROM inspections WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Catatan pemeriksaan tidak ditemukan.']);
            }
            $body = jsonInput();
            $inspDate = (string)($body['inspection_date'] ?? $existing['inspection_date']);
            $physCond = !empty($body['physical_condition'])
                ? normalizeConditionStatus((string)$body['physical_condition'])
                : (string)$existing['physical_condition'];
            $opStatus = !empty($body['operational_status'])
                ? normalizeOperationalStatus((string)$body['operational_status'], $physCond)
                : (string)$existing['operational_status'];

            $pdo->prepare(
                'UPDATE inspections SET
                    inspection_date = ?, inspector_name = ?, physical_condition = ?,
                    technical_condition = ?, operational_status = ?, damage_type = ?,
                    damage_level = ?, follow_up_recommendation = ?, notes = ?
                 WHERE id = ?'
            )->execute([
                $inspDate,
                trim((string)($body['inspector_name'] ?? $existing['inspector_name'])),
                $physCond,
                array_key_exists('technical_condition', $body) ? toNullableText($body['technical_condition']) : $existing['technical_condition'],
                $opStatus,
                array_key_exists('damage_type', $body) ? toNullableText($body['damage_type']) : $existing['damage_type'],
                array_key_exists('damage_level', $body) ? toNullableText($body['damage_level']) : $existing['damage_level'],
                array_key_exists('follow_up_recommendation', $body) ? toNullableText($body['follow_up_recommendation']) : $existing['follow_up_recommendation'],
                array_key_exists('notes', $body) ? toNullableText($body['notes']) : $existing['notes'],
                $id,
            ]);
            $pdo->prepare('UPDATE facilities SET condition_status = ?, operational_status = ?, last_inspection_date = ?, updated_at = NOW() WHERE id = ?')
                ->execute([$physCond, $opStatus, $inspDate, (int)$existing['facility_id']]);
            logAudit($pdo, $user, 'Perbarui Pemeriksaan', 'inspections', (string)$id, "Memperbarui pemeriksaan {$existing['inspection_code']}");
            respondJson(200, ['ok' => true]);
        }
        if ($method === 'DELETE') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
            $s = $pdo->prepare('SELECT inspection_code FROM inspections WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Catatan pemeriksaan tidak ditemukan.']);
            }
            $pdo->prepare('DELETE FROM inspections WHERE id = ?')->execute([$id]);
            logAudit($pdo, $user, 'Hapus Pemeriksaan', 'inspections', (string)$id, "Menghapus pemeriksaan {$existing['inspection_code']}");
            respondJson(200, ['ok' => true]);
        }
    }

    // ======================== KERUSAKAN ========================
    if ($route === '/damages' && $method === 'GET') {
        Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $rows = dbPrepareAll(
            $pdo,
            'SELECT dm.*, f.name AS facility_name, f.inventory_code, f.district_id, f.road_segment_id,
                    fc.code AS category_code, fc.name AS category_name, d.name AS district_name,
                    rs.segment_name, u.full_name AS reported_by_name
             FROM damages dm
             INNER JOIN facilities f ON f.id = dm.facility_id
             INNER JOIN facility_categories fc ON fc.id = f.category_id
             INNER JOIN districts d ON d.id = f.district_id
             LEFT JOIN road_segments rs ON rs.id = f.road_segment_id
             LEFT JOIN users u ON u.id = dm.reported_by
             ORDER BY dm.report_date DESC, dm.id DESC'
        );
        $history = dbPrepareAll($pdo, 'SELECT * FROM damage_status_history ORDER BY changed_at DESC');
        respondJson(200, ['damages' => $rows, 'history' => $history]);
    }

    if ($route === '/damages' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
        $body = jsonInput();
        $facilityId = (int)($body['facility_id'] ?? 0);
        $loc = trim((string)($body['damage_location'] ?? ''));
        $desc = trim((string)($body['description'] ?? ''));
        if (!$facilityId || $loc === '' || $desc === '') {
            respondJson(400, ['error' => 'Fasilitas, lokasi kerusakan, dan uraian kerusakan wajib diisi.']);
        }
        $reportNo = 'KRK-' . date('Y') . '-' . substr((string)time(), -6);
        $priority = (string)($body['priority'] ?? 'Sedang');
        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                "INSERT INTO damages (
                    report_number, report_date, facility_id, damage_location, damage_type,
                    description, cause, priority, handling_recommendation, follow_up_status, reported_by
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu', ?)"
            )->execute([
                $reportNo, (string)($body['report_date'] ?? date('Y-m-d')), $facilityId, $loc,
                toNullableText($body['damage_type'] ?? null), $desc, toNullableText($body['cause'] ?? null),
                $priority, toNullableText($body['handling_recommendation'] ?? null), $user['id'],
            ]);
            $dmgId = (int)$pdo->lastInsertId();
            $pdo->prepare(
                "INSERT INTO damage_status_history (damage_id, previous_status, new_status, changed_by, changed_by_name, notes)
                 VALUES (?, NULL, 'Menunggu', ?, ?, 'Laporan kerusakan dibuat')"
            )->execute([$dmgId, $user['id'], $user['full_name']]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            logServerException('damages.create', $e);
            respondJson(500, ['error' => 'Gagal menyimpan laporan kerusakan ke database.']);
        }
        logAudit($pdo, $user, 'Tambah Kerusakan', 'damages', (string)$dmgId, "Laporan kerusakan {$reportNo} ({$priority})");
        respondJson(201, ['id' => $dmgId, 'report_number' => $reportNo]);
    }

    if (preg_match('#^/damages/(\d+)/status$#', $route, $m) && $method === 'PATCH') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
        $id = (int)$m[1];
        $s = $pdo->prepare('SELECT id, report_number, follow_up_status FROM damages WHERE id = ?');
        $s->execute([$id]);
        $existing = $s->fetch();
        if (!$existing) {
            respondJson(404, ['error' => 'Laporan kerusakan tidak ditemukan.']);
        }
        $body = jsonInput();
        $nextStatus = trim((string)($body['follow_up_status'] ?? ''));
        if ($nextStatus === '') {
            respondJson(400, ['error' => 'Status tindak lanjut wajib dipilih.']);
        }
        $pdo->prepare('UPDATE damages SET follow_up_status = ?, updated_at = NOW() WHERE id = ?')->execute([$nextStatus, $id]);
        $pdo->prepare('INSERT INTO damage_status_history (damage_id, previous_status, new_status, changed_by, changed_by_name, notes) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$id, $existing['follow_up_status'], $nextStatus, $user['id'], $user['full_name'], toNullableText($body['notes'] ?? null)]);
        logAudit($pdo, $user, 'Ubah Status Kerusakan', 'damages', (string)$id, "Status {$existing['report_number']}: {$existing['follow_up_status']} -> {$nextStatus}");
        respondJson(200, ['ok' => true]);
    }

    if (preg_match('#^/damages/(\d+)$#', $route, $m)) {
        $id = (int)$m[1];
        if ($method === 'PATCH') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
            $s = $pdo->prepare('SELECT * FROM damages WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Laporan kerusakan tidak ditemukan.']);
            }
            $body = jsonInput();
            $loc = trim((string)($body['damage_location'] ?? $existing['damage_location']));
            $desc = trim((string)($body['description'] ?? $existing['description']));
            if ($loc === '' || $desc === '') {
                respondJson(400, ['error' => 'Lokasi dan uraian kerusakan wajib diisi.']);
            }
            $pdo->prepare(
                'UPDATE damages SET report_date = ?, damage_location = ?, damage_type = ?, description = ?, cause = ?, priority = ?, handling_recommendation = ?, updated_at = NOW() WHERE id = ?'
            )->execute([
                (string)($body['report_date'] ?? $existing['report_date']), $loc,
                array_key_exists('damage_type', $body) ? toNullableText($body['damage_type']) : $existing['damage_type'],
                $desc,
                array_key_exists('cause', $body) ? toNullableText($body['cause']) : $existing['cause'],
                (string)($body['priority'] ?? $existing['priority']),
                array_key_exists('handling_recommendation', $body) ? toNullableText($body['handling_recommendation']) : $existing['handling_recommendation'],
                $id,
            ]);
            logAudit($pdo, $user, 'Perbarui Laporan Kerusakan', 'damages', (string)$id, "Memperbarui laporan {$existing['report_number']}");
            respondJson(200, ['ok' => true]);
        }
        if ($method === 'DELETE') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
            $s = $pdo->prepare('SELECT report_number FROM damages WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Laporan kerusakan tidak ditemukan.']);
            }
            $pdo->prepare('DELETE FROM damages WHERE id = ?')->execute([$id]);
            logAudit($pdo, $user, 'Hapus Laporan Kerusakan', 'damages', (string)$id, "Menghapus laporan {$existing['report_number']}");
            respondJson(200, ['ok' => true]);
        }
    }

    // ======================== PERBAIKAN & PEMELIHARAAN ========================
    if ($route === '/maintenance' && $method === 'GET') {
        Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $rows = dbPrepareAll(
            $pdo,
            'SELECT m.*, f.name AS facility_name, f.inventory_code,
                    fc.code AS category_code, fc.name AS category_name, d.name AS district_name,
                    dm.report_number AS damage_report_number
             FROM maintenance_activities m
             INNER JOIN facilities f ON f.id = m.facility_id
             INNER JOIN facility_categories fc ON fc.id = f.category_id
             INNER JOIN districts d ON d.id = f.district_id
             LEFT JOIN damages dm ON dm.id = m.damage_id
             ORDER BY m.created_at DESC'
        );
        $detStmt = $pdo->prepare('SELECT * FROM maintenance_details WHERE maintenance_id = ?');
        foreach ($rows as &$row) {
            $detStmt->execute([(int)$row['id']]);
            $row['details'] = $detStmt->fetchAll();
        }
        unset($row);
        respondJson(200, ['maintenance' => $rows]);
    }

    if ($route === '/maintenance' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
        $body = jsonInput();
        $facilityId = (int)($body['facility_id'] ?? 0);
        $loc = trim((string)($body['work_location'] ?? ''));
        $desc = trim((string)($body['work_description'] ?? ''));
        if (!$facilityId || $loc === '' || $desc === '') {
            respondJson(400, ['error' => 'Fasilitas, lokasi pekerjaan, dan uraian pekerjaan wajib diisi.']);
        }
        $workNo = 'PKJ-' . date('Y') . '-' . substr((string)time(), -6);
        $status = (string)($body['status'] ?? 'Menunggu');
        $workType = (string)($body['work_type'] ?? 'Perbaikan');
        $condBefore = !empty($body['condition_before']) ? normalizeConditionStatus((string)$body['condition_before'], 'Rusak Ringan') : null;
        $condAfter = !empty($body['condition_after']) ? normalizeConditionStatus((string)$body['condition_after'], 'Baik') : null;
        $totalCost = toNullableNumber($body['total_cost'] ?? null);

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO maintenance_activities (
                    work_number, facility_id, damage_id, work_location, work_type,
                    start_date, target_date, completion_date, technician_id, technician_name,
                    work_description, condition_before, damage_type, condition_after,
                    total_cost, work_result, status, created_by
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $workNo, $facilityId, toNullableNumber($body['damage_id'] ?? null), $loc, $workType,
                toNullableText($body['start_date'] ?? null), toNullableText($body['target_date'] ?? null),
                toNullableText($body['completion_date'] ?? null),
                toNullableNumber($body['technician_id'] ?? null) ?: $user['id'],
                toNullableText($body['technician_name'] ?? null) ?: $user['full_name'],
                $desc, $condBefore, toNullableText($body['damage_type'] ?? null), $condAfter,
                $totalCost, toNullableText($body['work_result'] ?? null), $status, $user['id'],
            ]);
            $maintId = (int)$pdo->lastInsertId();

            if (is_array($body['details'] ?? null)) {
                $insDet = $pdo->prepare('INSERT INTO maintenance_details (maintenance_id, material_name, specification, quantity, unit, unit_cost, notes) VALUES (?, ?, ?, ?, ?, ?, ?)');
                foreach ($body['details'] as $det) {
                    $matName = trim((string)($det['material_name'] ?? ''));
                    if ($matName === '') {
                        continue;
                    }
                    $insDet->execute([
                        $maintId, $matName, toNullableText($det['specification'] ?? null),
                        toNullableNumber($det['quantity'] ?? 1) ?? 1, toNullableText($det['unit'] ?? null) ?: 'Unit',
                        toNullableNumber($det['unit_cost'] ?? null), toNullableText($det['notes'] ?? null),
                    ]);
                }
            }

            if (!empty($body['damage_id'])) {
                $pdo->prepare('UPDATE damages SET follow_up_status = ?, updated_at = NOW() WHERE id = ?')
                    ->execute([$status, (int)$body['damage_id']]);
            }
            if ($status === 'Dalam proses') {
                $pdo->prepare("UPDATE facilities SET operational_status = 'Dalam Perbaikan', updated_at = NOW() WHERE id = ?")->execute([$facilityId]);
            } elseif ($status === 'Selesai') {
                $tCond = $condAfter ?: 'Baik';
                $tOp = normalizeOperationalStatus(null, $tCond);
                $pdo->prepare('UPDATE facilities SET condition_status = ?, operational_status = ?, last_inspection_date = COALESCE(?, last_inspection_date), updated_at = NOW() WHERE id = ?')
                    ->execute([$tCond, $tOp, toNullableText($body['completion_date'] ?? null) ?: date('Y-m-d'), $facilityId]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            logServerException('maintenance.create', $e);
            respondJson(500, ['error' => 'Gagal menyimpan data pekerjaan pemeliharaan ke database.']);
        }

        logAudit($pdo, $user, 'Tambah Pekerjaan Pemeliharaan', 'maintenance_activities', (string)$maintId, "Pekerjaan {$workNo} ({$workType} - {$status})");
        respondJson(201, ['id' => $maintId, 'work_number' => $workNo]);
    }

    if (preg_match('#^/maintenance/(\d+)$#', $route, $m)) {
        $id = (int)$m[1];
        if ($method === 'PATCH') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
            $s = $pdo->prepare('SELECT * FROM maintenance_activities WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Data pekerjaan tidak ditemukan.']);
            }
            $body = jsonInput();
            $nextStatus = (string)($body['status'] ?? $existing['status']);
            $completionDate = $nextStatus === 'Selesai'
                ? (toNullableText($body['completion_date'] ?? null) ?: date('Y-m-d'))
                : (toNullableText($body['completion_date'] ?? null) ?: $existing['completion_date']);
            $condAfter = !empty($body['condition_after'])
                ? normalizeConditionStatus((string)$body['condition_after'])
                : ($existing['condition_after'] ?: (!empty($body['mark_facility_good']) ? 'Baik' : null));
            $condBefore = !empty($body['condition_before'])
                ? normalizeConditionStatus((string)$body['condition_before'], 'Rusak Ringan')
                : $existing['condition_before'];

            $pdo->prepare(
                'UPDATE maintenance_activities SET
                    work_location = COALESCE(?, work_location), work_type = COALESCE(?, work_type),
                    start_date = COALESCE(?, start_date), target_date = COALESCE(?, target_date),
                    technician_id = COALESCE(?, technician_id), technician_name = COALESCE(?, technician_name),
                    work_description = COALESCE(?, work_description), condition_before = ?,
                    damage_type = COALESCE(?, damage_type), status = ?, work_result = ?,
                    completion_date = ?, condition_after = COALESCE(?, condition_after),
                    total_cost = COALESCE(?, total_cost), updated_at = NOW()
                 WHERE id = ?'
            )->execute([
                toNullableText($body['work_location'] ?? null), toNullableText($body['work_type'] ?? null),
                toNullableText($body['start_date'] ?? null), toNullableText($body['target_date'] ?? null),
                toNullableNumber($body['technician_id'] ?? null), toNullableText($body['technician_name'] ?? null),
                toNullableText($body['work_description'] ?? null), $condBefore,
                toNullableText($body['damage_type'] ?? null), $nextStatus,
                array_key_exists('work_result', $body) ? toNullableText($body['work_result']) : $existing['work_result'],
                $completionDate, $condAfter, toNullableNumber($body['total_cost'] ?? null), $id,
            ]);

            if (is_array($body['new_materials'] ?? null)) {
                $insDet = $pdo->prepare('INSERT INTO maintenance_details (maintenance_id, material_name, specification, quantity, unit, unit_cost, notes) VALUES (?, ?, ?, ?, ?, ?, ?)');
                foreach ($body['new_materials'] as $det) {
                    $matName = trim((string)($det['material_name'] ?? ''));
                    if ($matName === '') {
                        continue;
                    }
                    $insDet->execute([
                        $id, $matName, toNullableText($det['specification'] ?? null),
                        toNullableNumber($det['quantity'] ?? 1) ?? 1, toNullableText($det['unit'] ?? null) ?: 'Unit',
                        toNullableNumber($det['unit_cost'] ?? null), toNullableText($det['notes'] ?? null),
                    ]);
                }
            }

            if (!empty($existing['damage_id'])) {
                $pdo->prepare('UPDATE damages SET follow_up_status = ?, updated_at = NOW() WHERE id = ?')
                    ->execute([$nextStatus, (int)$existing['damage_id']]);
            }
            $facilityId = (int)$existing['facility_id'];
            if ($nextStatus === 'Dalam proses') {
                $pdo->prepare("UPDATE facilities SET operational_status = 'Dalam Perbaikan', updated_at = NOW() WHERE id = ?")->execute([$facilityId]);
            } elseif ($nextStatus === 'Selesai') {
                $tCond = $condAfter ?: (!empty($body['mark_facility_good']) ? 'Baik' : null);
                if ($tCond) {
                    $tOp = normalizeOperationalStatus(null, $tCond);
                    $pdo->prepare('UPDATE facilities SET condition_status = ?, operational_status = ?, last_inspection_date = ?, updated_at = NOW() WHERE id = ?')
                        ->execute([$tCond, $tOp, $completionDate ?: date('Y-m-d'), $facilityId]);
                } else {
                    $pdo->prepare("UPDATE facilities SET operational_status = 'Berfungsi Normal', last_inspection_date = ?, updated_at = NOW() WHERE id = ?")
                        ->execute([$completionDate ?: date('Y-m-d'), $facilityId]);
                }
            }

            logAudit($pdo, $user, 'Perbarui Status Pekerjaan', 'maintenance_activities', (string)$id, "Pekerjaan {$existing['work_number']} diperbarui menjadi '{$nextStatus}'");
            respondJson(200, ['ok' => true]);
        }
        if ($method === 'DELETE') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
            $s = $pdo->prepare('SELECT work_number FROM maintenance_activities WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Data pekerjaan tidak ditemukan.']);
            }
            $pdo->prepare('DELETE FROM maintenance_activities WHERE id = ?')->execute([$id]);
            logAudit($pdo, $user, 'Hapus Pekerjaan Pemeliharaan', 'maintenance_activities', (string)$id, "Menghapus pekerjaan {$existing['work_number']}");
            respondJson(200, ['ok' => true]);
        }
    }

    // ======================== JADWAL PEMELIHARAAN ========================
    if ($route === '/schedules' && $method === 'GET') {
        Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $rows = dbPrepareAll(
            $pdo,
            'SELECT ms.*, f.name AS facility_name, f.inventory_code, d.name AS district_name,
                    u.full_name AS assigned_name
             FROM maintenance_schedules ms
             INNER JOIN facilities f ON f.id = ms.facility_id
             INNER JOIN districts d ON d.id = f.district_id
             LEFT JOIN users u ON u.id = ms.assigned_to
             ORDER BY ms.planned_date ASC'
        );
        respondJson(200, ['schedules' => $rows]);
    }

    if ($route === '/schedules' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
        $body = jsonInput();
        $facilityId = (int)($body['facility_id'] ?? 0);
        $plannedDate = trim((string)($body['planned_date'] ?? ''));
        if (!$facilityId || $plannedDate === '') {
            respondJson(400, ['error' => 'Fasilitas dan tanggal rencana wajib diisi.']);
        }
        $code = 'JDW-' . date('Y') . '-' . substr((string)time(), -6);
        $type = (string)($body['schedule_type'] ?? 'Pemeriksaan Rutin');
        $pdo->prepare(
            "INSERT INTO maintenance_schedules (schedule_code, facility_id, schedule_type, planned_date, due_date, assigned_to, status, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, 'Terjadwal', ?, ?)"
        )->execute([
            $code, $facilityId, $type, $plannedDate, toNullableText($body['due_date'] ?? null),
            toNullableNumber($body['assigned_to'] ?? null), toNullableText($body['notes'] ?? null), $user['id'],
        ]);
        $newId = (int)$pdo->lastInsertId();
        logAudit($pdo, $user, 'Tambah Jadwal Pemeliharaan', 'maintenance_schedules', (string)$newId, "Jadwal {$code} ({$type})");
        respondJson(201, ['id' => $newId, 'schedule_code' => $code]);
    }

    if (preg_match('#^/schedules/(\d+)$#', $route, $m)) {
        $id = (int)$m[1];
        if ($method === 'PATCH') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin', 'teknisi']);
            $s = $pdo->prepare('SELECT * FROM maintenance_schedules WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Jadwal pemeliharaan tidak ditemukan.']);
            }
            $body = jsonInput();
            $status = trim((string)($body['status'] ?? $existing['status']));
            $pdo->prepare(
                'UPDATE maintenance_schedules SET schedule_type = ?, planned_date = ?, due_date = ?, assigned_to = ?, status = ?, notes = ? WHERE id = ?'
            )->execute([
                (string)($body['schedule_type'] ?? $existing['schedule_type']),
                (string)($body['planned_date'] ?? $existing['planned_date']),
                array_key_exists('due_date', $body) ? toNullableText($body['due_date']) : $existing['due_date'],
                array_key_exists('assigned_to', $body) ? toNullableNumber($body['assigned_to']) : $existing['assigned_to'],
                $status,
                array_key_exists('notes', $body) ? toNullableText($body['notes']) : $existing['notes'],
                $id,
            ]);
            logAudit($pdo, $user, 'Ubah Jadwal Pemeliharaan', 'maintenance_schedules', (string)$id, "Jadwal {$existing['schedule_code']} diperbarui (status: {$status})");
            respondJson(200, ['ok' => true]);
        }
        if ($method === 'DELETE') {
            $user = Auth::requireRole($pdo, ['super_admin', 'admin']);
            $s = $pdo->prepare('SELECT schedule_code FROM maintenance_schedules WHERE id = ?');
            $s->execute([$id]);
            $existing = $s->fetch();
            if (!$existing) {
                respondJson(404, ['error' => 'Jadwal pemeliharaan tidak ditemukan.']);
            }
            $pdo->prepare('DELETE FROM maintenance_schedules WHERE id = ?')->execute([$id]);
            logAudit($pdo, $user, 'Hapus Jadwal Pemeliharaan', 'maintenance_schedules', (string)$id, "Menghapus jadwal {$existing['schedule_code']}");
            respondJson(200, ['ok' => true]);
        }
    }

    // ======================== FOTO & DOKUMEN ========================
    if ($route === '/media' && $method === 'GET') {
        Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $photos = dbPrepareAll($pdo, 'SELECT * FROM photos ORDER BY created_at DESC');
        $documents = dbPrepareAll($pdo, 'SELECT * FROM documents ORDER BY created_at DESC');
        respondJson(200, ['photos' => $photos, 'documents' => $documents]);
    }

    if ($route === '/media/upload' && $method === 'POST') {
        $user = Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        if (empty($_FILES['file'])) {
            respondJson(400, ['error' => 'File unggahan tidak ditemukan.']);
        }
        $file = $_FILES['file'];
        $uploadErr = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($uploadErr === UPLOAD_ERR_INI_SIZE || $uploadErr === UPLOAD_ERR_FORM_SIZE) {
            respondJson(413, ['error' => 'Ukuran berkas melebihi batas maksimal 10 MB.']);
        }
        if ($uploadErr !== UPLOAD_ERR_OK) {
            respondJson(400, ['error' => 'Berkas gagal diunggah ke server.']);
        }
        if ((int)$file['size'] <= 0 || (int)$file['size'] > SIFASKES_MAX_UPLOAD_BYTES) {
            respondJson(400, ['error' => 'Ukuran berkas harus antara 1 byte hingga 10 MB.']);
        }

        $kind = (($_POST['upload_kind'] ?? '') === 'document') ? 'document' : 'photo';
        $isPhoto = $kind === 'photo';
        $magic = inspectUploadedFileMagic((string)$file['tmp_name'], (string)($file['name'] ?? ''), $kind);
        if (empty($magic['valid'])) {
            respondJson(400, ['error' => (string)($magic['error'] ?? 'Format berkas tidak valid.')]);
        }

        $dirs = ensureStorageDirs();
        $targetDir = $isPhoto ? $dirs['photos'] : $dirs['documents'];
        $ext = (string)$magic['ext'];
        $detectedMime = (string)$magic['mime'];
        $uniqueName = time() . '-' . bin2hex(random_bytes(6)) . '.' . $ext;
        $destPath = $targetDir . DIRECTORY_SEPARATOR . $uniqueName;
        if (!move_uploaded_file($file['tmp_name'], $destPath)) {
            respondJson(500, ['error' => 'Gagal menyimpan berkas unggahan ke penyimpanan lokal.']);
        }

        $entityType = trim((string)($_POST['entity_type'] ?? 'facility'));
        $entityId = (int)($_POST['entity_id'] ?? 1);
        $relPath = $isPhoto ? "/api/files/photos/{$uniqueName}" : "/api/files/documents/{$uniqueName}";

        if ($isPhoto) {
            $photoCat = (string)($_POST['photo_category'] ?? 'Kondisi Lapangan');
            $pdo->prepare(
                'INSERT INTO photos (entity_type, entity_id, photo_category, file_name, file_path, mime_type, file_size, caption, taken_date, uploaded_by, uploader_name)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $entityType, $entityId, $photoCat, basename((string)$file['name']), $relPath,
                $detectedMime, (int)$file['size'], toNullableText($_POST['caption'] ?? null),
                toNullableText($_POST['taken_date'] ?? null) ?: date('Y-m-d'), $user['id'], $user['full_name'],
            ]);
            $newId = (int)$pdo->lastInsertId();
            logAudit($pdo, $user, 'Unggah Foto', 'photos', (string)$newId, "Mengunggah foto '{$file['name']}'");
            respondJson(201, ['id' => $newId, 'file_path' => $relPath]);
        }

        $title = trim((string)($_POST['title'] ?? basename((string)$file['name'])));
        $pdo->prepare(
            'INSERT INTO documents (entity_type, entity_id, title, file_name, file_path, mime_type, file_size, document_date, uploaded_by, uploader_name)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $entityType, $entityId, $title, basename((string)$file['name']), $relPath,
            $detectedMime, (int)$file['size'], toNullableText($_POST['document_date'] ?? null) ?: date('Y-m-d'),
            $user['id'], $user['full_name'],
        ]);
        $newId = (int)$pdo->lastInsertId();
        logAudit($pdo, $user, 'Unggah Dokumen', 'documents', (string)$newId, "Mengunggah dokumen '{$title}'");
        respondJson(201, ['id' => $newId, 'file_path' => $relPath]);
    }

    if ($route === '/files/token' && $method === 'POST') {
        $user = Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $body = jsonInput();
        $rawPath = trim((string)($body['file_path'] ?? ''));
        $cleanPath = explode('?', explode('#', $rawPath, 2)[0], 2)[0];
        $dirs = ensureStorageDirs();

        $targetPath = null;
        $baseDir = null;
        $safeName = null;

        if (preg_match('#^/api/files/(photos|documents)/([^/]+)$#', $cleanPath, $fm)) {
            $bucket = $fm[1] === 'documents' ? 'documents' : 'photos';
            $baseDir = realpath($bucket === 'documents' ? $dirs['documents'] : $dirs['photos']);
            $safeName = basename(rawurldecode($fm[2]));
            $targetPath = "/api/files/{$bucket}/{$safeName}";
        } elseif (preg_match('#^/api/backups/download/([^/]+)$#', $cleanPath, $bm)) {
            if ($user['role'] !== 'super_admin') {
                respondJson(403, ['error' => 'Hanya Super Admin yang dapat mengunduh berkas backup.']);
            }
            $baseDir = realpath($dirs['backups']);
            $safeName = basename(rawurldecode($bm[1]));
            $targetPath = "/api/backups/download/{$safeName}";
        } else {
            respondJson(400, ['error' => 'Path berkas tidak valid.']);
        }

        $resolved = ($baseDir && $safeName !== null) ? realpath($baseDir . DIRECTORY_SEPARATOR . $safeName) : false;
        if (!$baseDir || !$resolved || !str_starts_with($resolved, $baseDir . DIRECTORY_SEPARATOR) || !is_file($resolved)) {
            respondJson(404, ['error' => 'Berkas tidak ditemukan.']);
        }

        $issued = Auth::createFileDownloadToken($pdo, (int)$user['id'], $targetPath, Auth::FILE_TOKEN_MAX_TTL_SEC);
        respondJson(200, [
            'download_token' => $issued['token'],
            'expires_in' => $issued['expiresIn'],
            'url' => $targetPath . '?ft=' . rawurlencode($issued['token']),
        ]);
    }

    if (preg_match('#^/files/(photos|documents)/([^/]+)$#', $route, $m) && $method === 'GET') {
        $bucket = $m[1] === 'documents' ? 'documents' : 'photos';
        $safeName = basename($m[2]);
        $expectedPath = "/api/files/{$bucket}/{$safeName}";
        Auth::requireFileAccess($pdo, Auth::ALLOWED_ROLES, $expectedPath);

        $dirs = ensureStorageDirs();
        $baseDir = realpath($bucket === 'documents' ? $dirs['documents'] : $dirs['photos']);
        $resolved = $baseDir ? realpath($baseDir . DIRECTORY_SEPARATOR . $safeName) : false;
        if (!$baseDir || !$resolved || !str_starts_with($resolved, $baseDir . DIRECTORY_SEPARATOR) || !is_file($resolved)) {
            respondJson(404, ['error' => 'Berkas tidak ditemukan.']);
        }
        $mime = detectServeMimeFromFile($resolved, $bucket);
        if ($mime === null) {
            respondJson(415, ['error' => 'Format berkas tersimpan tidak valid atau rusak.']);
        }
        $metaSql = $bucket === 'photos'
            ? 'SELECT file_name FROM photos WHERE file_path = ? LIMIT 1'
            : 'SELECT file_name FROM documents WHERE file_path = ? LIMIT 1';
        $origName = (string)(dbPrepareScalar($pdo, $metaSql, [$expectedPath]) ?: $safeName);
        $downloadName = sanitizeDownloadFilename($origName);
        $disposition = $bucket === 'photos' ? 'inline' : 'attachment';

        header('Content-Type: ' . $mime);
        header('X-Content-Type-Options: nosniff');
        header('Content-Disposition: ' . $disposition . '; filename="' . $downloadName . '"');
        header('Cache-Control: no-store');
        header('Content-Length: ' . (string)filesize($resolved));
        readfile($resolved);
        exit;
    }

    // ======================== AUDIT LOGS & BACKUP ========================
    if ($route === '/audit-logs' && $method === 'GET') {
        Auth::requireRole($pdo, ['super_admin', 'admin']);
        $logs = dbPrepareAll($pdo, 'SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300');
        respondJson(200, ['audit_logs' => $logs]);
    }

    if ($route === '/audit-logs/export-event' && $method === 'POST') {
        $user = Auth::requireRole($pdo, Auth::ALLOWED_ROLES);
        $body = jsonInput();
        logAudit($pdo, $user, 'Ekspor Laporan', 'reports', (string)($body['report_type'] ?? 'laporan'), (string)($body['summary'] ?? 'Mengekspor laporan'));
        respondJson(200, ['ok' => true]);
    }

    if ($route === '/backups' && $method === 'GET') {
        Auth::requireRole($pdo, ['super_admin']);
        $rows = dbPrepareAll(
            $pdo,
            'SELECT b.*, u.full_name AS created_by_name FROM backups b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.created_at DESC'
        );
        respondJson(200, ['backups' => $rows]);
    }

    if ($route === '/backups/create' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin']);
        $body = jsonInput();
        $backupType = (string)($body['backup_type'] ?? 'Paket Lengkap');
        $storageNote = (string)($body['storage_note'] ?? 'Disimpan ke media penyimpanan eksternal kantor');
        try {
            $snapshot = BackupService::createSnapshot($pdo, $backupType, $storageNote, 'BKP', (int)$user['id'], (string)$user['username']);
            BackupService::pruneRetention(ensureStorageDirs()['backups'], $pdo, BackupService::MAX_RETENTION);
        } catch (Throwable $e) {
            logServerException('backups.create', $e);
            respondJson(500, ['error' => 'Gagal membuat arsip cadangan ke penyimpanan lokal.']);
        }
        logAudit($pdo, $user, 'Backup Data', 'backups', $snapshot['backup_code'], "Membuat backup '{$backupType}' ({$snapshot['backup_code']})");
        respondJson(201, [
            'backup_code' => $snapshot['backup_code'],
            'file_name' => $snapshot['file_name'],
            'file_size' => $snapshot['file_size'],
            'bundle' => $snapshot['bundle'],
        ]);
    }

    if (preg_match('#^/backups/download/([^/]+)$#', $route, $m) && $method === 'GET') {
        $safeName = basename($m[1]);
        $expectedPath = "/api/backups/download/{$safeName}";
        Auth::requireFileAccess($pdo, ['super_admin'], $expectedPath);
        $dirs = ensureStorageDirs();
        $baseDir = realpath($dirs['backups']);
        $resolved = $baseDir ? realpath($baseDir . DIRECTORY_SEPARATOR . $safeName) : false;
        if (!$baseDir || !$resolved || !str_starts_with($resolved, $baseDir . DIRECTORY_SEPARATOR) || !is_file($resolved)) {
            respondJson(404, ['error' => 'Berkas backup tidak ditemukan.']);
        }
        $cleanName = sanitizeDownloadFilename($safeName);
        header('Content-Type: application/json; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
        header('Content-Disposition: attachment; filename="' . $cleanName . '"');
        header('Cache-Control: no-store');
        readfile($resolved);
        exit;
    }

    if ($route === '/backups/restore' && $method === 'POST') {
        $user = Auth::requireRole($pdo, ['super_admin']);
        $body = jsonInput();
        $bundle = $body['bundle'] ?? null;

        try {
            $result = BackupService::restoreBundle(
                $pdo,
                $bundle,
                (int)$user['id'],
                (string)$user['username']
            );
        } catch (InvalidArgumentException $e) {
            respondJson(400, ['error' => $e->getMessage()]);
        } catch (Throwable $e) {
            logServerException('backups.restore', $e);
            respondJson(500, [
                'error' => 'Pemulihan data gagal diproses karena ketidaksesuaian relasi database. Seluruh data sebelumnya tetap utuh.',
            ]);
        }

        logAudit(
            $pdo,
            $user,
            'Pemulihan Data',
            'backups',
            (string)($bundle['backup_code'] ?? 'restore'),
            "Pemulihan data berhasil dijalankan (pra-pemulihan: {$result['pre_restore_code']})"
        );
        respondJson(200, [
            'ok' => true,
            'pre_restore_backup' => $result['pre_restore_backup'],
            'restored_tables' => $result['restored_tables'],
            'restored_files' => $result['restored_files'],
        ]);
    }

    return false;
}
