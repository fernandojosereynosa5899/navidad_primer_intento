import { SceneDescriptor } from '../types/scene';
import { createXmasTree3DEngine } from './xmasTree3D';
import { createChristmasEveEngine } from './christmasEve';
import { createLiminalFieldEngine } from './liminalField';
import { createTypoTree3DEngine } from './typoTree3D';

export const SCENES: SceneDescriptor[] = [
  {
    id: 'xmasTree3D',
    tabLabel: 'Árbol de Luz',
    subtitle: 'Bajo la aurora invernal, cada luz guarda un deseo',
    rendererType: 'webgl',
    accentColor: '#fbbf24',
    dedicationTemplate: (name) => `Que esta luz ilumine cada día de tu año, ${name}`,
    createEngine: createXmasTree3DEngine,
  },
  {
    id: 'christmasEve',
    tabLabel: 'Nochebuena',
    subtitle: 'Fuego lento, nieve en la ventana y calma en el hogar',
    rendererType: '2d',
    accentColor: '#fb923c',
    dedicationTemplate: (name) => `Calidez, paz y hogar en esta Nochebuena para ${name}`,
    createEngine: createChristmasEveEngine,
  },
  {
    id: 'liminalField',
    tabLabel: 'Campo Liminal',
    subtitle: 'Un prado infinito bajo la luna y sus secretos',
    rendererType: 'webgl',
    accentColor: '#60a5fa',
    dedicationTemplate: (name) => `Bajo un cielo sereno de diciembre, un deseo para ${name}`,
    createEngine: createLiminalFieldEngine,
  },
  {
    id: 'typoTree3D',
    tabLabel: 'Constelaciones',
    subtitle: 'Donde las estrellas tejen una galaxia para ti',
    rendererType: 'webgl',
    accentColor: '#34d399',
    dedicationTemplate: (name) => `Feliz Navidad 2026 y un año brillante, ${name}`,
    createEngine: createTypoTree3DEngine,
  },
];
