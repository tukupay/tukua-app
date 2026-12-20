/** The class register from photos: /attendance/class-photo (Tukua API, 20 Dec 2026). */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { deskFetch } from './deskApi';

export type ClassPhotoStatus = { on: boolean; may_switch: boolean; ready: boolean };
export type PhotoFace = {
  status: 'matched' | 'check' | 'other_class' | 'unknown';
  student_id?: string;
  student_ids?: string[];
  /** Only for a face the teacher has to name. */
  image_base64?: string;
};
export type ClassPhotoResult = {
  faces: PhotoFace[];
  present: string[];
  with_face: string[];
  too_small: number;
  tokens_used: number;
};

/** Big enough to tell 40 to 50 faces apart, small enough for a phone connection. */
const LONGEST_SIDE = 2400;

/** The photo the right way up and shrunk, as base64 JPEG. */
export async function shrinkPhoto(asset: { uri: string; width: number; height: number }): Promise<string> {
  const job = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > LONGEST_SIDE) {
    job.resize(asset.width >= asset.height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE });
  }
  const out = await (await job.renderAsync()).saveAsync({ base64: true, compress: 0.82, format: SaveFormat.JPEG });
  if (!out.base64) throw new Error('That photo could not be read. Take it again.');
  return out.base64;
}

export const fetchClassPhotoStatus = () => deskFetch<ClassPhotoStatus>('/attendance/class-photo');

export const switchClassPhoto = (on: boolean) =>
  deskFetch('/attendance/class-photo/switch', { method: 'POST', body: { on, parents_agreed: on } });

export const readClassPhoto = (classId: string, imageBase64: string) =>
  deskFetch<ClassPhotoResult>('/attendance/class-photo/read', {
    method: 'POST',
    body: { class_id: classId, image_base64: imageBase64 },
    timeoutMs: 90_000,
  });

export const saveClassFace = (classId: string, studentId: string, imageBase64: string) =>
  deskFetch<{ saved: boolean }>('/attendance/class-photo/face', {
    method: 'POST',
    body: { class_id: classId, student_id: studentId, image_base64: imageBase64 },
    timeoutMs: 60_000,
  });
