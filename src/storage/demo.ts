import { workspaceKey } from './workspace';
import { resetReferenceImages } from './referenceImages';

export async function resetDemo() {
  const keys = Object.keys(localStorage).filter(key =>
    key === workspaceKey || key === 'color-cosmetics-users-v1' || key.startsWith('color-cosmetics-notes:'));
  await resetReferenceImages();
  keys.forEach(key => localStorage.removeItem(key));
}
