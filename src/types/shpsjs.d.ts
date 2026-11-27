
declare module "shpjs" {
  function shp(
    input: ArrayBuffer | Uint8Array
  ): Promise<any>;

  export default shp;
}
