import { api, apiFetchBlob } from '@/lib/apiClient.js';

export function fetchRiders() {
  return api.get('/riders').then((r) => r.riders);
}

/** @param {object} body */
export function createRider(body) {
  return api.post('/riders', body).then((r) => r.rider);
}

/** @param {string} id @param {object} body */
export function updateRider(id, body) {
  return api.patch(`/riders/${id}`, body).then((r) => r.rider);
}

/** @param {string} id */
export function deleteRider(id) {
  return api.delete(`/riders/${id}`);
}

/** @param {string} riderId @param {File} file @param {string} expiresAt */
export function uploadLicense(riderId, file, expiresAt) {
  const form = new FormData();
  form.append('file', file);
  form.append('expiresAt', expiresAt);
  return api.upload(`/riders/${riderId}/documents/license`, form).then((r) => r.rider);
}

/**
 * Déclaration du certificat médical ou du questionnaire de santé : aucun
 * fichier n'est envoyé, le club vérifie l'original (ADR 010).
 * @param {string} riderId @param {string} expiresAt
 */
export function declareMedicalCertificate(riderId, expiresAt) {
  return api
    .put(`/riders/${riderId}/medical-declaration`, { attestation: true, expiresAt })
    .then((r) => r.rider);
}

/**
 * Récupère la licence déjà téléversée (la sienne), pour relecture.
 * @param {string} riderId
 * @returns {Promise<Blob>}
 */
export function fetchLicenseDocument(riderId) {
  return apiFetchBlob(`/riders/${riderId}/documents/license`);
}

/** @param {string} riderId */
export function fetchRiderAffinities(riderId) {
  return api.get(`/riders/${riderId}/affinities`).then((r) => r.affinities);
}

/** @param {string} riderId @param {string} horseId @param {string} affinity */
export function upsertRiderAffinity(riderId, horseId, affinity) {
  return api.put(`/riders/${riderId}/affinities/${horseId}`, { affinity }).then((r) => r.affinity);
}

export function fetchHorses() {
  return api.get('/horses').then((r) => r.horses);
}
