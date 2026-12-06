export type PhotoStyle = {
  id: string;
  label: string;
  color: string;
};

// Canonical built-in style folders used by the Cloudinary camera library.
// Keep these IDs stable: they are part of the existing Cloudinary paths.
export const PHOTO_STYLES: readonly PhotoStyle[] = [
  { id: 'cleavage',   label: 'Cleavage',     color: '#E53935' },
  { id: 'highslit',   label: 'High Slit',    color: '#FF5722' },
  { id: 'legs',       label: 'Legs Spread',  color: '#FF9800' },
  { id: 'normal',     label: 'Normal Photo', color: '#546E7A' },
  { id: 'nude',       label: 'Nude',         color: '#C62828' },
  { id: 'seminude',   label: 'Semi Nude',    color: '#6A1B9A' },
  { id: 'sleeping',   label: 'Sleeping',     color: '#4527A0' },
  { id: 'saree',      label: 'Saree Tuck',   color: '#00897B' },
];
