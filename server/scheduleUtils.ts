import { db, getSalonSettings } from './db.ts';
import type { Appointment, BusinessHours, DaySchedule } from '../src/types.ts';

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getDaySchedule(dateStr: string, businessHours: BusinessHours): { isDayOff: boolean; schedule: DaySchedule | null } {
  if (businessHours.daysOffDates?.includes(dateStr)) {
    return { isDayOff: true, schedule: null };
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
  const sched = businessHours[dow];
  if (!sched || !sched.open) {
    return { isDayOff: true, schedule: sched ?? null };
  }
  return { isDayOff: false, schedule: sched };
}

export function getActiveAppointmentsForDate(dateStr: string, excludeId?: string): Appointment[] {
  const rows = db
    .prepare(
      `SELECT a.*, c.full_name as client_name, c.phone as client_phone
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.date = ? AND a.status NOT IN ('Cancelado', 'Não compareceu')
       ORDER BY a.start_time ASC`
    )
    .all(dateStr) as Record<string, unknown>[];

  return rows
    .filter((r) => !excludeId || String(r.id) !== excludeId)
    .map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      clientName: String(r.client_name ?? ''),
      clientPhone: String(r.client_phone ?? ''),
      serviceId: r.service_id ? String(r.service_id) : null,
      serviceName: String(r.service_name),
      date: String(r.date),
      startTime: String(r.start_time),
      endTime: String(r.end_time),
      durationMinutes: Number(r.duration_minutes),
      status: String(r.status) as Appointment['status'],
      notes: String(r.notes ?? ''),
      reminderSent: Boolean(r.reminder_sent),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
}

export interface ConflictCheckResult {
  ok: boolean;
  reason?: string;
  endTime: string;
}

export function validateAppointmentSlot(
  dateStr: string,
  startTime: string,
  durationMinutes: number,
  excludeId?: string
): ConflictCheckResult {
  const startMin = timeToMinutes(startTime);
  if (startMin < 0 || durationMinutes <= 0) {
    return { ok: false, reason: 'Horário ou duração inválidos.', endTime: startTime };
  }
  const endMin = startMin + durationMinutes;
  const endTime = minutesToTime(endMin);

  const settings = getSalonSettings();
  const { isDayOff, schedule } = getDaySchedule(dateStr, settings.businessHours);
  if (isDayOff || !schedule) {
    return { ok: false, reason: `O salão está fechado ou marcado como folga em ${dateStr}.`, endTime };
  }

  const openMin = timeToMinutes(schedule.start);
  const closeMin = timeToMinutes(schedule.end);
  if (startMin < openMin || endMin > closeMin) {
    return {
      ok: false,
      reason: `Horário fora do expediente (${schedule.start} às ${schedule.end}).`,
      endTime,
    };
  }

  if (schedule.breakStart && schedule.breakEnd) {
    const bStart = timeToMinutes(schedule.breakStart);
    const bEnd = timeToMinutes(schedule.breakEnd);
    if (bStart >= 0 && bEnd > bStart && startMin < bEnd && endMin > bStart) {
      return {
        ok: false,
        reason: `O horário coincide com o intervalo configurado (${schedule.breakStart} às ${schedule.breakEnd}).`,
        endTime,
      };
    }
  }

  const existing = getActiveAppointmentsForDate(dateStr, excludeId);
  for (const appt of existing) {
    const aStart = timeToMinutes(appt.startTime);
    const aEnd = timeToMinutes(appt.endTime);
    if (startMin < aEnd && endMin > aStart) {
      return {
        ok: false,
        reason: `Conflito de horário com ${appt.clientName || 'outra cliente'} (${appt.startTime}–${appt.endTime} · ${appt.serviceName}).`,
        endTime,
      };
    }
  }

  return { ok: true, endTime };
}

export interface FreeInterval {
  startTime: string;
  endTime: string;
  durationMinutes: number;
  suggestedStarts: string[];
}

export function getFreeIntervalsForDate(dateStr: string, requiredMinutes = 30): {
  isOpen: boolean;
  intervals: FreeInterval[];
} {
  const settings = getSalonSettings();
  const { isDayOff, schedule } = getDaySchedule(dateStr, settings.businessHours);
  if (isDayOff || !schedule) {
    return { isOpen: false, intervals: [] };
  }

  const openMin = timeToMinutes(schedule.start);
  const closeMin = timeToMinutes(schedule.end);
  if (openMin < 0 || closeMin <= openMin) {
    return { isOpen: false, intervals: [] };
  }

  const blocked: Array<{ start: number; end: number }> = [];
  if (schedule.breakStart && schedule.breakEnd) {
    const bStart = timeToMinutes(schedule.breakStart);
    const bEnd = timeToMinutes(schedule.breakEnd);
    if (bStart >= 0 && bEnd > bStart) {
      blocked.push({ start: bStart, end: bEnd });
    }
  }

  const appts = getActiveAppointmentsForDate(dateStr);
  for (const appt of appts) {
    const s = timeToMinutes(appt.startTime);
    const e = timeToMinutes(appt.endTime);
    if (s >= 0 && e > s) {
      blocked.push({ start: s, end: e });
    }
  }

  blocked.sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const blk of blocked) {
    if (merged.length === 0 || blk.start > merged[merged.length - 1].end) {
      merged.push({ ...blk });
    } else {
      merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, blk.end);
    }
  }

  const intervals: FreeInterval[] = [];
  let cursor = openMin;

  for (const blk of merged) {
    if (blk.start > cursor) {
      const gap = blk.start - cursor;
      if (gap >= requiredMinutes) {
        const starts: string[] = [];
        for (let t = cursor; t + requiredMinutes <= blk.start; t += 30) {
          starts.push(minutesToTime(t));
        }
        intervals.push({
          startTime: minutesToTime(cursor),
          endTime: minutesToTime(blk.start),
          durationMinutes: gap,
          suggestedStarts: starts,
        });
      }
    }
    cursor = Math.max(cursor, blk.end);
  }

  if (closeMin > cursor) {
    const gap = closeMin - cursor;
    if (gap >= requiredMinutes) {
      const starts: string[] = [];
      for (let t = cursor; t + requiredMinutes <= closeMin; t += 30) {
        starts.push(minutesToTime(t));
      }
      intervals.push({
        startTime: minutesToTime(cursor),
        endTime: minutesToTime(closeMin),
        durationMinutes: gap,
        suggestedStarts: starts,
      });
    }
  }

  return { isOpen: true, intervals };
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getTodayDateStr(): string {
  const now = new Date();
  const yy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}
