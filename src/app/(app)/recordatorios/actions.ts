"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { TrackingType, ConfirmMode } from "@/generated/prisma/enums";
import type { Recurrence } from "@/lib/recurrence";
import type { FormFieldDef, FormValues } from "@/lib/form-schema";

function revalidateAll() {
  revalidatePath("/");
  revalidatePath("/recordatorios");
}

function parseTaskFields(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;

  const trackingType: TrackingType =
    formData.get("trackingType") === "COMPOUND" ? TrackingType.COMPOUND : TrackingType.SIMPLE;

  let confirmMode: ConfirmMode | null = null;
  let formSchema: FormFieldDef[] | null = null;
  if (trackingType === TrackingType.COMPOUND) {
    confirmMode = formData.get("confirmMode") === "FORM" ? ConfirmMode.FORM : ConfirmMode.SLIDER;
    if (confirmMode === ConfirmMode.FORM) {
      const raw = String(formData.get("formSchema") ?? "[]");
      formSchema = JSON.parse(raw);
    }
  }

  const recurrenceType = String(formData.get("recurrenceType") ?? "NONE");
  let recurrence: Recurrence | null = null;
  let dueDate: Date | null = null;
  let dueHasTime = false;

  if (recurrenceType === "DAILY") {
    recurrence = { type: "DAILY" };
  } else if (recurrenceType === "WEEKDAYS") {
    const days = JSON.parse(String(formData.get("weekdays") ?? "[]")) as number[];
    recurrence = { type: "WEEKDAYS", days };
  } else if (recurrenceType === "MONTHLY") {
    const days = JSON.parse(String(formData.get("monthlyDays") ?? "[]")) as number[];
    const lastDay = formData.get("monthlyLastDay") === "true";
    recurrence = { type: "MONTHLY", days, lastDay };
  } else {
    // "Una vez" — has a date, optionally a specific time of day.
    const dueDateRaw = String(formData.get("dueDate") ?? "");
    dueHasTime = formData.get("dueHasTime") === "true";
    if (dueDateRaw) {
      const dueTimeRaw = String(formData.get("dueTime") ?? "");
      dueDate =
        dueHasTime && dueTimeRaw ? new Date(`${dueDateRaw}T${dueTimeRaw}`) : new Date(dueDateRaw);
    }
  }

  const tagsRaw = String(formData.get("tags") ?? "");
  const tagNames = tagsRaw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  return {
    title,
    description,
    trackingType,
    confirmMode,
    formSchema,
    dueDate,
    dueHasTime,
    recurrence,
    tagNames,
  };
}

export async function createTask(formData: FormData) {
  const {
    title,
    description,
    trackingType,
    confirmMode,
    formSchema,
    dueDate,
    dueHasTime,
    recurrence,
    tagNames,
  } = parseTaskFields(formData);
  if (!title) return;

  await prisma.task.create({
    data: {
      title,
      description,
      trackingType,
      confirmMode,
      formSchema: formSchema ?? undefined,
      dueDate: recurrence ? null : dueDate,
      dueHasTime: recurrence ? false : dueHasTime,
      recurrence: recurrence ?? undefined,
      tags: {
        connectOrCreate: tagNames.map((name) => ({
          where: { name },
          create: { name },
        })),
      },
    },
  });

  revalidateAll();
}

export async function updateTask(id: string, formData: FormData) {
  const {
    title,
    description,
    trackingType,
    confirmMode,
    formSchema,
    dueDate,
    dueHasTime,
    recurrence,
    tagNames,
  } = parseTaskFields(formData);
  if (!title) return;

  await prisma.task.update({
    where: { id },
    data: {
      title,
      description,
      trackingType,
      confirmMode,
      formSchema:
        formSchema ??
        (trackingType === TrackingType.COMPOUND ? undefined : Prisma.JsonNull),
      dueDate: recurrence ? null : dueDate,
      dueHasTime: recurrence ? false : dueHasTime,
      recurrence: recurrence ?? undefined,
      tags: {
        set: [],
        connectOrCreate: tagNames.map((name) => ({
          where: { name },
          create: { name },
        })),
      },
    },
  });

  revalidateAll();
}

export async function archiveTask(id: string) {
  await prisma.task.update({ where: { id }, data: { active: false } });
  revalidateAll();
}

export async function deleteTask(id: string) {
  await prisma.task.delete({ where: { id } });
  revalidateAll();
}

/** Simple confirm (slider) — no form data, just marks the occurrence done. */
export async function completeTask(taskId: string, forDate: string) {
  await prisma.taskCompletion.upsert({
    where: { taskId_forDate: { taskId, forDate: new Date(forDate) } },
    create: { taskId, forDate: new Date(forDate) },
    update: {},
  });
  revalidateAll();
}

export async function uncompleteTask(taskId: string, forDate: string) {
  await prisma.taskCompletion.deleteMany({
    where: { taskId, forDate: new Date(forDate) },
  });
  revalidateAll();
}

/** Slider confirm reached from the task list's "completar" screen. */
export async function completeTaskFromScreen(taskId: string, forDate: string) {
  await prisma.taskCompletion.upsert({
    where: { taskId_forDate: { taskId, forDate: new Date(forDate) } },
    create: { taskId, forDate: new Date(forDate) },
    update: {},
  });
  revalidateAll();
  redirect("/recordatorios");
}

/** Form-mode confirm, filled directly from the task list. */
export async function completeTaskWithData(taskId: string, forDate: string, data: FormValues) {
  await prisma.taskCompletion.upsert({
    where: { taskId_forDate: { taskId, forDate: new Date(forDate) } },
    create: { taskId, forDate: new Date(forDate), data },
    update: { data },
  });
  revalidateAll();
  redirect("/recordatorios");
}
