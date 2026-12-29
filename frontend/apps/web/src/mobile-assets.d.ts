declare module "virtual:mobile-assets" {
  interface MobileAssetsManifest {
    images: string[];
    apk: string | null;
  }

  const mobileAssets: MobileAssetsManifest;
  export default mobileAssets;
}
