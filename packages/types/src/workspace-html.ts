import { z } from 'zod';

export const MAX_WORKSPACE_HTML_BYTES = 32 * 1024 * 1024;

function boundedText(limit: number) {
  return z
    .string()
    .max(limit)
    .refine(
      (value) =>
        value.length <= limit / 3 || (value.length <= limit && new TextEncoder().encode(value).length <= limit),
    );
}

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const path = boundedText(4096)
  .min(1)
  .refine((value) => !value.includes('\0') && /\.html?$/i.test(value));
const absolute = /^(?:\/|[a-z]:[\\/])/i;
const folder = boundedText(4096).regex(absolute);
const target = { path, projectId: id.optional(), chatId: id.optional(), folder: folder.optional() };

/** A chat alone is one without a project, and stands for its own folder. */
function scoped(value: z.infer<typeof unscoped>) {
  if (value.folder && (!value.projectId || value.chatId)) return false;
  return !!value.projectId || !!value.chatId || absolute.test(value.path);
}

const unscoped = z.strictObject(target);
export const WorkspaceHtmlTargetSchema = unscoped.refine(scoped);
export type WorkspaceHtmlTarget = z.infer<typeof WorkspaceHtmlTargetSchema>;
export const WorkspaceHtmlRequestSchema = z
  .strictObject({
    ...target,
    purpose: z.enum(['preview', 'report', 'source']),
  })
  .refine(scoped);
export type WorkspaceHtmlRequest = z.infer<typeof WorkspaceHtmlRequestSchema>;

const location = {
  absolutePath: path.regex(absolute),
  access: z.enum(['project', 'worktree', 'external']),
  /** The chat's worktree is gone, and this is the copy that stayed with the chat. */
  kept: z.boolean().optional(),
};
const ticket = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const WorkspaceHtmlGrantSchema = z.strictObject({
  ...location,
  documentId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  ticket,
});
export type WorkspaceHtmlGrant = z.infer<typeof WorkspaceHtmlGrantSchema>;
export const WorkspaceHtmlRedemptionSchema = z.strictObject({ ticket });
export type WorkspaceHtmlRedemption = z.infer<typeof WorkspaceHtmlRedemptionSchema>;
export const WorkspaceHtmlSourceSchema = z.strictObject({ ...location, content: boundedText(10 * 1024 * 1024) });
export type WorkspaceHtmlSource = z.infer<typeof WorkspaceHtmlSourceSchema>;
const assets = z.record(boundedText(4096), boundedText(MAX_WORKSPACE_HTML_BYTES));
export const WorkspaceReportSchema = z.strictObject({
  html: boundedText(10 * 1024 * 1024).min(1),
  scripts: assets,
  styles: assets,
  images: assets,
});
export type WorkspaceReport = z.infer<typeof WorkspaceReportSchema>;
export const WorkspaceHtmlPreviewSchema = z.union([
  z.strictObject({ ...location, srcDoc: boundedText(MAX_WORKSPACE_HTML_BYTES).min(1) }),
  z.strictObject({ ...location, report: WorkspaceReportSchema, hostUrl: z.string() }),
]);
export type WorkspaceHtmlPreview = z.infer<typeof WorkspaceHtmlPreviewSchema>;
