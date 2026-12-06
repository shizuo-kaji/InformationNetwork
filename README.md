# InformationNetwork

A probabilistic graphical model of information sharing in a directed network. The web app estimates the probability that each agent holds the information and the probability that it reaches someone outside the network. Section 3 of the accompanying chapter describes the model.

[Web app on GitHub Pages](https://shizuo-kaji.github.io/InformationNetwork/) · [Research notebook](firewall_graph.ipynb) · [Book chapter](https://doi.org/10.1007/978-981-99-6540-3_10)

For local use, run `python -m http.server 8000` from this directory and open [localhost:8000](http://localhost:8000/).

## Schematic Figure

![Five-agent bottleneck network. Agents 1 and 2 acquire information and pass it to agent 0, which can transmit it to agents 3 and 4. Either may then divulge it outside the network.](docs/schematic.svg)

*Figure 1. In the notebook’s bottleneck example, all paths from the information source to the outside pass through agent 0. Each arrow is labeled with its acquisition, delivery, or divulging probability.*

## Citation

```bibtex
@incollection{teramoto2024firewall,
  author    = {Teramoto, Shinto and Kaji, Shizuo and Osada, Shota},
  title     = {The Internal Network Structure that Affects Firewall Vulnerability},
  booktitle = {The Law and Ethics of Data Sharing in Health Sciences},
  editor    = {Corrales Compagnucci, Marcelo and Minssen, Timo and Fenwick, Mark
               and Aboy, Mateo and Liddell, Kathleen},
  publisher = {Springer},
  address   = {Singapore},
  year      = {2024},
  pages     = {173--198},
  doi       = {10.1007/978-981-99-6540-3_10}
}
```
