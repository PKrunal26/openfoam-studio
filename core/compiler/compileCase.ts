/**
 * Case compiler (phase 3): turns a Case Model into a complete ESI OpenFOAM case.
 * Wind tunnel and duct scenarios become blockMesh (background box) +
 * snappyHexMesh (cut around the Shape builder parts, written as STL) +
 * simpleFoam, with k-omega SST or laminar flow and force coefficients on the
 * parts. The teaching cavity keeps its bundled, benchmarked starter (null).
 */
import fs from 'fs'
import path from 'path'
import { createHash } from 'node:crypto'
import type { CaseModel, MeshFineness } from '../caseModel/caseModel.js'
import { partBounds, partsBounds, windTunnel, type Bounds, type Vec3 } from '../caseModel/geometry.js'
import { solidsToStl } from './stl.js'

export interface CompiledCase {
  /** Case-relative path → file text (LF line endings). */
  files: Record<string, string>
  warnings: string[]
  summary: { solver: string; backgroundCells: number; surfaceLevel: number; frontalArea: number; domain: Bounds }
}

/** Background cells across one body length, and snappy's surface refinement level. */
const FINENESS: Record<MeshFineness, { perLength: number; level: number }> = {
  coarse: { perLength: 3, level: 2 },
  medium: { perLength: 4, level: 3 },
  fine: { perLength: 6, level: 4 },
}

const num = (v: number) => Number(v.toPrecision(6)).toString()
const vec = (v: readonly number[]) => `(${v.map(num).join(' ')})`

function header(cls: string, object: string, location?: string): string {
  return `/*--------------------------------*- C++ -*----------------------------------*\\
  =========                 |
  \\\\      /  F ield         | OpenFOAM: The Open Source CFD Toolbox
   \\\\    /   O peration     | Website:  https://www.openfoam.com
    \\\\  /    A nd           | Version:  v2606
     \\\\/     M anipulation  | Written by OpenFOAM Studio's case compiler
\\*---------------------------------------------------------------------------*/
FoamFile
{
    version     2.0;
    format      ascii;
    class       ${cls};${location ? `\n    location    "${location}";` : ''}
    object      ${object};
}
// * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * //

`
}
const footer = '\n// ************************************************************************* //\n'
const dict = (cls: string, object: string, body: string, location?: string) => header(cls, object, location) + body.trim() + '\n' + footer

interface Domain {
  bounds: Bounds
  /** Patch name → which block faces it covers and its wall/slip kind. */
  patches: Array<{ name: string; type: 'patch' | 'wall'; faces: string[]; role: 'inlet' | 'outlet' | 'wall' | 'slip' }>
  length: number
}

// Hex vertex order: 0 (min) … 7, faces named by the side they sit on.
const FACE = {
  xmin: '(0 4 7 3)', xmax: '(1 2 6 5)', ymin: '(0 1 5 4)', ymax: '(3 7 6 2)', zmin: '(0 3 2 1)', zmax: '(4 5 6 7)',
}

function domainFor(model: CaseModel): Domain {
  if (model.geometry.domain === 'pipe-interior') {
    const D = model.flow.referenceLength > 0 ? model.flow.referenceLength : 0.05
    const body = partsBounds(model.geometry.parts)
    const extent = body ? Math.max(body.max[1] - body.min[1], body.max[2] - body.min[2]) : 0
    const side = Math.max(D, 2 * extent)
    const x0 = body ? body.min[0] - 3 * side : 0
    const x1 = body ? body.max[0] + 10 * side : 12 * side
    const cy = body ? (body.min[1] + body.max[1]) / 2 : 0
    const cz = body ? (body.min[2] + body.max[2]) / 2 : side / 2
    return {
      bounds: { min: [x0, cy - side / 2, cz - side / 2], max: [x1, cy + side / 2, cz + side / 2] },
      length: side,
      patches: [
        { name: 'inlet', type: 'patch', faces: [FACE.xmin], role: 'inlet' },
        { name: 'outlet', type: 'patch', faces: [FACE.xmax], role: 'outlet' },
        { name: 'walls', type: 'wall', faces: [FACE.ymin, FACE.ymax, FACE.zmin, FACE.zmax], role: 'wall' },
      ],
    }
  }
  const t = windTunnel(model)
  return {
    bounds: { min: t.min, max: t.max },
    length: t.length,
    patches: [
      { name: 'inlet', type: 'patch', faces: [FACE.xmin], role: 'inlet' },
      { name: 'outlet', type: 'patch', faces: [FACE.xmax], role: 'outlet' },
      { name: 'ground', type: 'wall', faces: [FACE.zmin], role: 'wall' },
      { name: 'sides', type: 'patch', faces: [FACE.ymin, FACE.ymax, FACE.zmax], role: 'slip' },
    ],
  }
}

function blockMeshDict(d: Domain, fineness: MeshFineness): { text: string; cells: Vec3 } {
  const h = d.length / FINENESS[fineness].perLength
  const cells = d.bounds.max.map((v, i) => Math.max(1, Math.round((v - d.bounds.min[i]!) / h))) as Vec3
  const [a, b] = [d.bounds.min, d.bounds.max]
  const corners = [[a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]]
  // The tunnel corners are written exactly, so readers can match them against the Case Model.
  const exact = (p: number[]) => `(${p.join(' ')})`
  const text = dict('dictionary', 'blockMeshDict', `
scale   1;

// Domain ${exact(a as number[])} to ${exact(b as number[])}
vertices
(
${corners.map((c) => `    ${exact(c)}`).join('\n')}
);

blocks
(
    hex (0 1 2 3 4 5 6 7) (${cells.join(' ')}) simpleGrading (1 1 1)
);

boundary
(
${d.patches.map((p) => `    ${p.name}\n    {\n        type ${p.type};\n        faces\n        (\n${p.faces.map((f) => `            ${f}`).join('\n')}\n        );\n    }`).join('\n')}
);
`)
  return { text, cells }
}

function seedPoint(model: CaseModel, d: Domain): Vec3 {
  // A point in the fluid, off every cell face (odd fractions) and outside every part.
  const span = d.bounds.max.map((v, i) => v - d.bounds.min[i]!)
  const candidates: Vec3[] = [[0.0731, 0.1137, 0.6173], [0.9311, 0.8713, 0.5371], [0.0531, 0.5113, 0.9173]]
    .map((f) => f.map((x, i) => d.bounds.min[i]! + x * span[i]!) as Vec3)
  const inside = (p: Vec3) => model.geometry.parts.some((part) => {
    const b = partBounds(part)
    return p.every((v, i) => v >= b.min[i]! && v <= b.max[i]!)
  })
  return candidates.find((p) => !inside(p)) ?? candidates[0]!
}

function snappyDict(model: CaseModel, d: Domain): string {
  const level = FINENESS[model.mesh.fineness].level
  return dict('dictionary', 'snappyHexMeshDict', `
castellatedMesh true;
snap            true;
addLayers       false;

geometry
{
    body.stl
    {
        type triSurfaceMesh;
        name body;
    }
}

castellatedMeshControls
{
    maxLocalCells       2000000;
    maxGlobalCells      4000000;
    minRefinementCells  10;
    maxLoadUnbalance    0.10;
    nCellsBetweenLevels 3;
    features            ();
    refinementSurfaces
    {
        body
        {
            level (${level} ${level});
            patchInfo { type wall; }
        }
    }
    resolveFeatureAngle 30;
    refinementRegions   {}
    locationInMesh      ${vec(seedPoint(model, d))};
    allowFreeStandingZoneFaces true;
}

snapControls
{
    nSmoothPatch    3;
    tolerance       2.0;
    nSolveIter      30;
    nRelaxIter      5;
    nFeatureSnapIter 10;
    implicitFeatureSnap true;
    explicitFeatureSnap false;
    multiRegionFeatureSnap false;
}

addLayersControls
{
    relativeSizes   true;
    layers          {}
    expansionRatio  1.0;
    finalLayerThickness 0.3;
    minThickness    0.1;
    nGrow           0;
    featureAngle    60;
    nRelaxIter      3;
    nSmoothSurfaceNormals 1;
    nSmoothNormals  3;
    nSmoothThickness 10;
    maxFaceThicknessRatio 0.5;
    maxThicknessToMedialRatio 0.3;
    minMedialAxisAngle 90;
    nBufferCellsNoExtrude 0;
    nLayerIter      50;
}

meshQualityControls
{
    maxNonOrtho     65;
    maxBoundarySkewness 20;
    maxInternalSkewness 4;
    maxConcave      80;
    minVol          1e-13;
    minTetQuality   1e-15;
    minArea         -1;
    minTwist        0.02;
    minDeterminant  0.001;
    minFaceWeight   0.05;
    minVolRatio     0.01;
    minTriangleTwist -1;
    nSmoothScale    4;
    errorReduction  0.75;
    relaxed
    {
        maxNonOrtho 75;
    }
}

writeFlags      ();
mergeTolerance  1e-6;
`)
}

function frontalArea(model: CaseModel): { area: number; centre: Vec3 } {
  const b = partsBounds(model.geometry.parts)
  if (!b) return { area: 1, centre: [0, 0, 0] }
  return {
    area: Math.max(1e-9, (b.max[1] - b.min[1]) * (b.max[2] - b.min[2])),
    centre: b.min.map((v, i) => (v + b.max[i]!) / 2) as Vec3,
  }
}

function controlDict(model: CaseModel, extraFunctions: string): string {
  const { area, centre } = frontalArea(model)
  const hasBody = model.geometry.parts.some((p) => !p.hole)
  const forces = hasBody ? `
    forceCoeffs
    {
        type            forceCoeffs;
        libs            (forces);
        writeControl    timeStep;
        writeInterval   1;
        patches         ("body.*");
        rho             rhoInf;
        rhoInf          ${num(model.fluid.density)};
        CofR            ${vec(centre)};
        liftDir         (0 0 1);
        dragDir         (1 0 0);
        pitchAxis       (0 1 0);
        magUInf         ${num(model.flow.speed)};
        lRef            ${num(model.flow.referenceLength)};
        Aref            ${num(area)};
    }` : ''
  return dict('dictionary', 'controlDict', `
application     simpleFoam;

startFrom       startTime;
startTime       0;
stopAt          endTime;
endTime         ${model.run.endTime};
deltaT          1;

writeControl    timeStep;
writeInterval   ${model.run.writeInterval};
purgeWrite      0;
writeFormat     ascii;
writePrecision  8;
writeCompression off;
timeFormat      general;
timePrecision   6;
runTimeModifiable true;

functions
{${forces}${extraFunctions}
}
`, 'system')
}

function fvSchemes(turbulent: boolean, scalarField?: string): string {
  return dict('dictionary', 'fvSchemes', `
ddtSchemes      { default steadyState; }

gradSchemes
{
    default         Gauss linear;
    grad(U)         cellLimited Gauss linear 1;
}

divSchemes
{
    default         none;
    div(phi,U)      bounded Gauss linearUpwind grad(U);
${turbulent ? '    div(phi,k)      bounded Gauss upwind;\n    div(phi,omega)  bounded Gauss upwind;\n' : ''}${scalarField ? `    div(phi,${scalarField})  bounded Gauss upwind;\n` : ''}    div((nuEff*dev2(T(grad(U))))) Gauss linear;
}

laplacianSchemes { default Gauss linear limited corrected 0.33; }
interpolationSchemes { default linear; }
snGradSchemes   { default limited corrected 0.33; }
wallDist        { method meshWave; }
`, 'system')
}

function fvSolution(turbulent: boolean, scalarField?: string): string {
  const names = ['U', ...(turbulent ? ['k', 'omega'] : []), ...(scalarField ? [scalarField] : [])]
  const fields = names.length > 1 ? `(${names.join('|')})` : 'U'
  return dict('dictionary', 'fvSolution', `
solvers
{
    p
    {
        solver          GAMG;
        smoother        GaussSeidel;
        tolerance       1e-7;
        relTol          0.1;
    }
    "${fields}"
    {
        solver          smoothSolver;
        smoother        symGaussSeidel;
        tolerance       1e-8;
        relTol          0.1;
    }
}

SIMPLE
{
    nNonOrthogonalCorrectors 0;
    consistent      yes;
    residualControl
    {
        p               1e-4;
        U               1e-5;${turbulent ? '\n        "(k|omega)"     1e-5;' : ''}
    }
}

relaxationFactors
{
    equations
    {
        U               0.9;
        ".*"            0.7;
    }
}
`, 'system')
}

type FieldKind = 'U' | 'p' | 'k' | 'omega' | 'nut'

function boundaryEntry(kind: FieldKind, role: 'inlet' | 'outlet' | 'wall' | 'slip', values: { U: string; k: string; omega: string }): string {
  switch (kind) {
    case 'U': return role === 'inlet' ? `type fixedValue; value uniform ${values.U};`
      : role === 'outlet' ? `type inletOutlet; inletValue uniform (0 0 0); value uniform ${values.U};`
      : role === 'wall' ? 'type noSlip;' : 'type slip;'
    case 'p': return role === 'outlet' ? 'type fixedValue; value uniform 0;' : role === 'slip' ? 'type slip;' : 'type zeroGradient;'
    case 'k': return role === 'inlet' ? `type fixedValue; value uniform ${values.k};`
      : role === 'outlet' ? `type inletOutlet; inletValue uniform ${values.k}; value uniform ${values.k};`
      : role === 'wall' ? `type kqRWallFunction; value uniform ${values.k};` : 'type slip;'
    case 'omega': return role === 'inlet' ? `type fixedValue; value uniform ${values.omega};`
      : role === 'outlet' ? `type inletOutlet; inletValue uniform ${values.omega}; value uniform ${values.omega};`
      : role === 'wall' ? `type omegaWallFunction; value uniform ${values.omega};` : 'type slip;'
    case 'nut': return role === 'wall' ? 'type nutkWallFunction; value uniform 0;' : role === 'slip' ? 'type slip;' : 'type calculated; value uniform 0;'
  }
}

function fieldFile(kind: FieldKind, d: Domain, values: { U: string; k: string; omega: string }, hasBody: boolean): string {
  const cls = kind === 'U' ? 'volVectorField' : 'volScalarField'
  const dims = { U: '[0 1 -1 0 0 0 0]', p: '[0 2 -2 0 0 0 0]', k: '[0 2 -2 0 0 0 0]', omega: '[0 0 -1 0 0 0 0]', nut: '[0 2 -1 0 0 0 0]' }[kind]
  const internal = { U: values.U, p: '0', k: values.k, omega: values.omega, nut: '0' }[kind]
  const entries = d.patches.map((p) => `    ${p.name}\n    {\n        ${boundaryEntry(kind, p.role, values)}\n    }`)
  if (hasBody) entries.push(`    "body.*"\n    {\n        ${boundaryEntry(kind, 'wall', values)}\n    }`)
  return dict(cls, kind, `
dimensions      ${dims};

internalField   uniform ${internal};

boundaryField
{
${entries.join('\n')}
}
`, '0')
}

function scalarFile(field: string, kind: 'heat' | 'dye', d: Domain, ambient: number, source: number, hasBody: boolean): string {
  const role = (r: 'inlet' | 'outlet' | 'wall' | 'slip') => r === 'inlet' ? `type fixedValue; value uniform ${num(ambient)};`
    : r === 'outlet' ? `type inletOutlet; inletValue uniform ${num(ambient)}; value uniform ${num(ambient)};`
    : 'type zeroGradient;'
  const entries = d.patches.map((p) => `    ${p.name}\n    {\n        ${role(p.role)}\n    }`)
  if (hasBody) entries.push(`    "body.*"\n    {\n        type fixedValue; value uniform ${num(source)};\n    }`)
  return dict('volScalarField', field, `
dimensions      ${kind === 'heat' ? '[0 0 0 1 0 0 0]' : '[0 0 0 0 0 0 0]'};

internalField   uniform ${num(ambient)};

boundaryField
{
${entries.join('\n')}
}
`, '0')
}

function scalarFunction(field: string, kind: 'heat' | 'dye', model: CaseModel): string {
  // Diffusivity = alphaD·nu + alphaDt·nut: Prandtl (heat) or Schmidt (dye) number of air or water.
  const water = model.fluid.kinematicViscosity < 5e-6
  const laminar = kind === 'heat' ? (water ? 7 : 0.71) : (water ? 1000 : 1)
  return `
    ${field}Transport
    {
        type            scalarTransport;
        libs            (solverFunctionObjects);
        field           ${field};
        alphaD          ${num(1 / laminar)};
        alphaDt         ${num(1 / 0.85)};
        writeControl    writeTime;
    }`
}

export interface CompileOptions {
  /** Extra controlDict function objects (phase 5 passive scalars). */
  extraFunctions?: string
  extraFiles?: Record<string, string>
}

/** Null for scenarios that keep a bundled starter (the teaching cavity). */
export function compileCase(model: CaseModel, options: CompileOptions = {}): CompiledCase | null {
  if (model.geometry.domain === 'box') return null
  const solids = model.geometry.parts.filter((p) => !p.hole)
  if (model.geometry.domain === 'wind-tunnel' && !solids.length) throw new Error('Add a shape in the Shape builder first: the wind tunnel is empty.')

  const warnings: string[] = []
  if (model.geometry.parts.some((p) => p.hole)) warnings.push('Holes are drawn but not cut yet: the mesh treats each solid part whole.')
  if (model.physics.timeMode === 'transient') warnings.push('Transient runs are not compiled yet: this case runs steady (simpleFoam).')

  const d = domainFor(model)
  const turbulent = model.physics.turbulence === 'kOmegaSST'
  const U = model.flow.speed
  const k = 1.5 * (0.05 * U) ** 2
  const omega = Math.sqrt(k) / (0.09 ** 0.25 * 0.1 * Math.max(model.flow.referenceLength, 1e-6))
  const values = { U: `(${num(U)} 0 0)`, k: num(k), omega: num(omega) }
  const block = blockMeshDict(d, model.mesh.fineness)
  const scalar = model.physics.scalar
  const scalarField = scalar ? (scalar.kind === 'heat' ? 'T' : 'dye') : undefined

  const files: Record<string, string> = {
    'system/blockMeshDict': block.text,
    'system/controlDict': controlDict(model, (scalar && scalarField ? scalarFunction(scalarField, scalar.kind, model) : '') + (options.extraFunctions ?? '')),
    'system/fvSchemes': fvSchemes(turbulent, scalarField),
    'system/fvSolution': fvSolution(turbulent, scalarField),
    'constant/transportProperties': dict('dictionary', 'transportProperties', `
transportModel  Newtonian;

nu              ${num(model.fluid.kinematicViscosity)};
`, 'constant'),
    'constant/turbulenceProperties': dict('dictionary', 'turbulenceProperties', turbulent ? `
simulationType  RAS;

RAS
{
    RASModel        kOmegaSST;
    turbulence      on;
    printCoeffs     on;
}
` : `
simulationType  laminar;
`, 'constant'),
  }
  if (solids.length) {
    files['system/snappyHexMeshDict'] = snappyDict(model, d)
    files['constant/triSurface/body.stl'] = solidsToStl(model.geometry.parts)
  }
  const kinds: FieldKind[] = turbulent ? ['U', 'p', 'k', 'omega', 'nut'] : ['U', 'p']
  for (const kind of kinds) files[`0/${kind}`] = fieldFile(kind, d, values, solids.length > 0)
  if (scalar && scalarField) files[`0/${scalarField}`] = scalarFile(scalarField, scalar.kind, d, scalar.ambient, scalar.source, solids.length > 0)
  Object.assign(files, options.extraFiles ?? {})

  return {
    files,
    warnings,
    summary: {
      solver: 'simpleFoam',
      backgroundCells: block.cells[0] * block.cells[1] * block.cells[2],
      surfaceLevel: FINENESS[model.mesh.fineness].level,
      frontalArea: frontalArea(model).area,
      domain: d.bounds,
    },
  }
}

/** Replace a case folder's inputs (0/, constant/, system/) with a compiled case. LF endings. */
export function writeCompiledCase(caseDir: string, compiled: CompiledCase, stampPath?: string): void {
  for (const sub of ['0', 'constant', 'system']) fs.rmSync(path.join(caseDir, sub), { recursive: true, force: true })
  for (const [rel, text] of Object.entries(compiled.files)) {
    const target = path.join(caseDir, ...rel.split('/'))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, text.replace(/\r\n/g, '\n'))
  }
  if (stampPath) fs.writeFileSync(stampPath, JSON.stringify(caseFileHashes(caseDir), null, 2))
}

function caseFileHashes(caseDir: string): Record<string, string> {
  const hashes: Record<string, string> = {}
  const walk = (dir: string, rel: string) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(path.join(dir, entry.name), childRel)
      else if (entry.isFile()) hashes[childRel] = createHash('sha256').update(fs.readFileSync(path.join(dir, entry.name))).digest('hex')
    }
  }
  for (const sub of ['0', 'constant', 'system']) walk(path.join(caseDir, sub), sub)
  return hashes
}

function sameHashes(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) if (a[key] !== b[key]) return false
  return true
}

/** For projects compiled before stamps existed: does the case differ from fresh compiler output? */
export function caseDiffersFromCompiled(caseDir: string, compiled: CompiledCase): boolean {
  const expected: Record<string, string> = {}
  for (const [rel, text] of Object.entries(compiled.files)) expected[rel] = createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex')
  return !sameHashes(expected, caseFileHashes(caseDir))
}

/**
 * True when the case files differ from what the compiler last wrote: the assistant or the
 * editor changed them (e.g. an S-bend blockMeshDict the Case Model cannot describe), so a
 * run must not recompile over them. A case with no stamp was never compiled: not edited.
 */
export function caseEditedSinceCompile(caseDir: string, stampPath: string): boolean {
  if (!fs.existsSync(stampPath)) return false
  let stamp: Record<string, string>
  try { stamp = JSON.parse(fs.readFileSync(stampPath, 'utf8')) } catch { return false }
  return !sameHashes(stamp, caseFileHashes(caseDir))
}
