import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

const toForm = (r: ImagePicker.ImagePickerResult): FormData | null => {
  const asset = r.canceled ? undefined : r.assets[0];
  if (!asset) return null;
  const form = new FormData();
  // Expo's fetch does not accept React Native's { uri } objects; it needs a real Blob.
  form.append('photo', (Platform.OS === 'web' ? asset.file! : new File(asset.uri)) as Blob, 'photo.jpg');
  return form;
};

/** Opens the system photo picker (no gallery permission needed). Returns null if cancelled. */
export async function pickPhoto() {
  return toForm(await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], quality: 0.85,
    // Asks iOS for JPEG; the server cannot decode HEIC.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  }));
}

/** Camera only: choosing from the gallery would defeat a live selfie check. 'denied' means no camera permission. */
export async function takeSelfie(): Promise<FormData | null | 'denied'> {
  if (Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'denied';
  return toForm(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, cameraType: ImagePicker.CameraType.front }));
}

export interface Picked { uri: string; blob: Blob }
const toPicked = (r: ImagePicker.ImagePickerResult): Picked[] =>
  r.canceled ? [] : r.assets.map((a) => ({ uri: a.uri, blob: (Platform.OS === 'web' ? a.file! : new File(a.uri)) as Blob }));

/** Several photos for a chat. */
export async function pickPhotos(limit: number) {
  return toPicked(await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], quality: 0.85, allowsMultipleSelection: true, selectionLimit: limit,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  })).slice(0, limit);
}
/** The back camera, for a chat photo. 'denied' means no camera permission. */
export async function takePhoto(): Promise<Picked[] | 'denied'> {
  if (Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'denied';
  return toPicked(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 }));
}
